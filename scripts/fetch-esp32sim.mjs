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
import { validatePin, checkPatches, installStatus, installBuiltOutputs } from './esp32sim-lib.mjs';

const ROM_HELP = `esp32sim mask ROMs (Espressif esp-rom-elfs, Apache-2.0; never committed, never bundled in the app)
  What: the two Xtensa chip ROMs the engine runs real firmware against.
    esp32s3_rev0_rom.elf   ESP32-S3 mask ROM,        949,552 bytes   (used for ESP32-S3 boards)
    esp32_rev300_rom.elf   classic ESP32 mask ROM,   857,500 bytes   (used for classic ESP32 boards)
  Download: one archive of about 4.9 MB (esp-rom-elfs release 20260528, 17 files). Only these two files are kept, about 1.8 MB on disk.
  Checked before anything is used: archive size cap and SHA-256, bounded unpack, then each file's size, SHA-256 and ELF structure,
  all against the values pinned in engines/esp32sim/pin.json. Hosts: github.com and GitHub release asset hosts, https only.
  Installed to: <dest>/roms (default desktop/vendor/esp32sim/roms), replaced atomically; a failed run leaves the old install.
  The desktop app uses the ESP32-S3 ROM for an ESP32-S3 board that has a merged flash image loaded. The classic ESP32 ROM is not used by the app yet.`;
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
// Check each patch before applying it, and name it when it does not fit: `git apply` is all-or-nothing, so a patch that
// duplicates an earlier one's hunks dies here, and the raw git error alone leaves a person guessing which file to look at.
// A patch whose sha256 matches can still be unappliable - the digest proves it has not changed, not that it works.
for (const p of pin.patches) {
  const file = path.join(engineDir, p.file);
  const check = spawnSync('git', ['apply', '--check', '--whitespace=nowarn', file], { cwd: src, encoding: 'utf8' });
  if (check.status !== 0) {
    const lines = String(check.stderr ?? '').trim().split('\n').slice(0, 6).join('\n  ');
    console.error(`engine patch ${p.file} does not apply on top of the patches before it (pin ${pin.commit.slice(0, 12)}):\n  ${lines}`);
    console.error('Nothing was installed. Fix the patch and its sha256 in engines/esp32sim/pin.json, then re-run.');
    process.exit(1);
  }
  run('git', ['apply', '--whitespace=nowarn', file], src);
}
run('sh', ['tools/wasm-build.sh'], src);

try { installBuiltOutputs(pin, src, dest); } catch (e) { console.error(`install refused: ${e.message}`); process.exit(1); }
console.log(`installed esp32sim to ${dest}`);
try { await acquireRoms(); } catch (e) { console.error(`ROM install refused (engine installed without ROMs): ${e.message}`); process.exit(1); }
