// Optional engine add-on: builds the pinned esp32sim (MIT) to WebAssembly into desktop/vendor/esp32sim (git-ignored).
//   node scripts/fetch-esp32sim.mjs            install (needs git, rustup with wasm32-unknown-unknown, sh)
//   node scripts/fetch-esp32sim.mjs --roms    only (re)install the verified mask ROMs; safe to re-run after a failed or partial download
//   node scripts/fetch-esp32sim.mjs --help    describe what is downloaded
//   node scripts/fetch-esp32sim.mjs --status   print whether a matching build is installed (exit 0 either way)
// The app runs without it: S3/ESP32 then use the built-in interpreter and say so.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { setMemoryMax } from './wasm-limits.mjs';
import { validatePin, checkPatches, installStatus, sha256File } from './esp32sim-lib.mjs';

const ROM_HELP = `esp32sim mask ROMs (Espressif esp-rom-elfs, Apache-2.0; never committed, never bundled in the app)
  What: the two Xtensa chip ROMs the engine runs real firmware against.
    esp32s3_rev0_rom.elf   ESP32-S3 mask ROM,        949,552 bytes   (used for ESP32-S3 boards)
    esp32_rev300_rom.elf   classic ESP32 mask ROM,   857,500 bytes   (used for classic ESP32 boards)
  Download: one archive of about 4.9 MB (esp-rom-elfs release 20260528, 17 files). Only these two files are kept, about 1.8 MB on disk.
  Checked before anything is used: archive size cap and SHA-256, bounded unpack, then each file's size, SHA-256 and ELF structure,
  all against the values pinned in engines/esp32sim/pin.json. Hosts: github.com and GitHub release asset hosts, https only.
  Installed to: <dest>/roms (default desktop/vendor/esp32sim/roms), replaced atomically; a failed run leaves the old install.
  ROMs are not used by the app yet (the ESP32-S3 and classic boards still run on the built-in interpreter).`;
if (process.argv.includes('--help') || process.argv.includes('-h')) { console.log(`usage: node scripts/fetch-esp32sim.mjs [--roms | --status | --help]\n\n${ROM_HELP}`); process.exit(0); }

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
  if (to.endsWith('.wasm')) {
    // Declare the linear-memory maximum in the module itself (see scripts/wasm-limits.mjs); the hash recorded below is of this file.
    fs.writeFileSync(to, setMemoryMax(new Uint8Array(fs.readFileSync(from)), pin.memoryMaxPages));
  } else fs.copyFileSync(from, to);
  files[path.basename(o)] = sha256File(to);
}
fs.writeFileSync(path.join(dest, 'install.json'), JSON.stringify({ name: pin.name, commit: pin.commit, license: pin.license, patchSha256: pin.patches.map((p) => p.sha256), files, accuracyLabel: pin.accuracyLabel, builtAt: new Date().toISOString() }, null, 2) + '\n');
console.log(`installed esp32sim to ${dest}`);
try { await acquireRoms(); } catch (e) { console.error(`ROM install refused (engine installed without ROMs): ${e.message}`); process.exit(1); }
