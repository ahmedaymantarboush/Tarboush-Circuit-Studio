import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { execFileSync } from 'node:child_process';
import react from '@vitejs/plugin-react';
import { createStudioApi } from './server/api.mjs';
import { esp32simWebPlugin } from './server/esp32simWebPlugin.mjs';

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

/** The esp32sim worker is emitted at a fixed name so the desktop server can give that one response its own CSP. */
export const esp32simWorkerBuild = {
  format: 'es' as const,
  rollupOptions: { output: { entryFileNames: 'assets/[name].js' } },
};


/** The committer date of HEAD as "YYYY-MM-DD HH:MM UTC", or 'unknown' outside a git checkout. */
function commitTime(): string {
  try {
    const iso = execFileSync('git', ['show', '-s', '--format=%cI', 'HEAD'], { encoding: 'utf8' }).trim();
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'unknown';
    return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  base: './',
  // The dev server watches the project, and .cache holds build output that is not source: the Rust target directory for the
  // engine alone is thousands of files, and watching it exhausts the OS file-watcher limit and kills `npm start` with ENOSPC
  // before the app is reachable. Nothing under .cache is imported by the app.
  server: { watch: { ignored: ['**/.cache/**'] } },
  // The build note names the commit, not the moment the machine ran: a wall-clock stamp here made every build produce a
  // different bundle hash from identical sources, so the packaged app could never be reproduced byte for byte. The committer
  // date of HEAD is a property of the commit, so the same sha always yields the same bundle.
  define: { __BUILD_TIME__: JSON.stringify(commitTime()) },
  worker: esp32simWorkerBuild,
  plugins: [react(), workspaceProjectsPlugin(), studioBackendPlugin(), esp32simWebPlugin()],
});
