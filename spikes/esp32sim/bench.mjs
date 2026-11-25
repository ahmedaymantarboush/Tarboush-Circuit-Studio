#!/usr/bin/env node
// usage: ESP32SIM_DIR=/path/to/esp32sim node bench.mjs [seconds] [repeats]
import { runAll } from './bench-core.mjs';
import os from 'node:os';
const simDir = process.env.ESP32SIM_DIR;
if (!simDir) { console.error('set ESP32SIM_DIR to an esp32sim checkout with web/wasm/esp32sim.wasm built and ROM ELFs fetched'); process.exit(2); }
const rows = await runAll({ simDir, seconds: +(process.argv[2] || 3), repeats: +(process.argv[3] || 5) });
console.log(JSON.stringify({ runtime: { node: process.versions.node, v8: process.versions.v8, electron: process.versions.electron || null, chrome: process.versions.chrome || null, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model, cpus: os.cpus().length }, rows }, null, 2));
