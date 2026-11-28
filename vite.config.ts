import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createStudioApi } from './server/api.mjs';
import { createEsp32simWebApi } from './server/esp32simWeb.mjs';

function scanProjectsDirectory(rootDir: string) {
  const projectsDir = path.join(rootDir, 'Projects');
  const bundled: Array<{ folder: string; tcsText: string; extraFiles: Record<string, string> }> = [];
  if (!fs.existsSync(projectsDir)) return bundled;

  const entries = fs.readdirSync(projectsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const projPath = path.join(projectsDir, entry.name);
    const tcsPath = path.join(projPath, 'project.tcs');
    if (!fs.existsSync(tcsPath)) continue;

    const tcsText = fs.readFileSync(tcsPath, 'utf-8');
    const extraFiles: Record<string, string> = {};

    const walk = (dir: string, relBase: string) => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        if (item.name.startsWith('.')) continue;
        const full = path.join(dir, item.name);
        const rel = relBase ? `${relBase}/${item.name}` : item.name;
        if (item.isDirectory()) {
          walk(full, rel);
        } else if (item.name !== 'project.tcs' && fs.statSync(full).size < 256_000) {
          extraFiles[rel] = fs.readFileSync(full, 'utf-8');
        }
      }
    };
    walk(projPath, '');
    bundled.push({ folder: entry.name, tcsText, extraFiles });
  }
  return bundled;
}

export function workspaceProjectsPlugin(): Plugin {
  const virtualId = 'virtual:workspace-projects';
  const resolvedId = '\0' + virtualId;
  return {
    name: 'workspace-projects-plugin',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
      return null;
    },
    load(id) {
      if (id !== resolvedId) return null;
      const projects = scanProjectsDirectory(process.cwd());
      return `export const workspaceProjects = ${JSON.stringify(projects)};`;
    },
  };
}

export function studioBackendPlugin(): Plugin {
  const root = process.cwd();
  const api = createStudioApi({ root, projectsDir: path.join(root, 'Projects') });
  return {
    name: 'studio-backend',
    configureServer(server) {
      server.middlewares.use(api);
    },
    configurePreviewServer(server) {
      server.middlewares.use(api);
    },
  };
}

/** Loopback-only dev/preview endpoints that serve the verified esp32sim engine and ROMs (server/esp32simWeb.mjs). */
export function esp32simWebPlugin(): Plugin {
  const root = process.cwd();
  const engineDir = path.join(root, 'desktop', 'vendor', 'esp32sim');
  let romPolicy: unknown;
  try { romPolicy = JSON.parse(fs.readFileSync(path.join(root, 'engines', 'esp32sim', 'pin.json'), 'utf8')).romElfs; } catch { romPolicy = undefined; }
  const api = createEsp32simWebApi({ engineDir, romDir: path.join(engineDir, 'roms'), romPolicy });
  return {
    name: 'esp32sim-web-bridge',
    configureServer(server) { server.middlewares.use(api); },
    configurePreviewServer(server) { server.middlewares.use(api); },
  };
}

/** The esp32sim worker is emitted at a fixed name so the desktop server can give that one response its own CSP. */
export const esp32simWorkerBuild = {
  format: 'es' as const,
  rollupOptions: { output: { entryFileNames: 'assets/[name].js' } },
};

export default defineConfig({
  base: './',
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC') },
  worker: esp32simWorkerBuild,
  plugins: [react(), workspaceProjectsPlugin(), studioBackendPlugin(), esp32simWebPlugin()],
});
