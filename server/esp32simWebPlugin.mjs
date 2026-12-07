// Vite plugin for the loopback esp32sim web bridge. The storage deny rule is registered FIRST, ahead of Vite's own static and
// /@fs serving, and again in server.fs.deny as a second layer. Used by vite.config.ts and by the dev/preview integration tests.
import fs from 'node:fs';
import path from 'node:path';
import { createEsp32simWebApi, denyEngineStorage } from './esp32simWeb.mjs';
import { createRomFetcher } from './esp32simRomFetch.mjs';

export function esp32simWebPlugin(root = process.cwd()) {
  const engineDir = path.join(root, 'desktop', 'vendor', 'esp32sim');
  let romPolicy;
  try { romPolicy = JSON.parse(fs.readFileSync(path.join(root, 'engines', 'esp32sim', 'pin.json'), 'utf8')).romElfs; } catch { romPolicy = undefined; }
  const romDir = path.join(engineDir, 'roms');
  // The in-app ROM download, when the ROM policy is readable: the page asks, the server downloads and verifies.
  let romFetch;
  try { romFetch = romPolicy ? createRomFetcher({ romDir, romPolicy }) : undefined; } catch { romFetch = undefined; }
  const api = createEsp32simWebApi({ engineDir, romDir, romPolicy, romFetch });
  return {
    name: 'esp32sim-web-bridge',
    enforce: 'pre',
    config() { return { server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/desktop/vendor/**', '**/vendor/esp32sim/**', '**/.cache/**'] } } }; },
    configureServer(server) { server.middlewares.use(denyEngineStorage); server.middlewares.use(api); },
    configurePreviewServer(server) { server.middlewares.use(denyEngineStorage); server.middlewares.use(api); },
  };
}
