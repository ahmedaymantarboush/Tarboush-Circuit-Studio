// Local "studio" backend: toolchain discovery, project files and git/GitHub.
// Mounted by the Vite dev server (npm start) and by the Electron desktop app.
// Never exposed beyond loopback; every request must come from the app itself.
import fs from 'node:fs';
import path from 'node:path';
import { GitService, safeFolder } from './git.mjs';
import { listTools, setOverride } from './tools.mjs';
import { setIdfPath, idfInfo, runIdf, readBuiltImage, startIdfBuild, buildProgress, buildLog, cancelBuild, runningBuildSession } from './idfBuild.mjs';
import { GeminiWebSession } from './geminiWeb.mjs';
import { arduinoInfo, arduinoBoards, runArduinoBuild } from './arduinoBuild.mjs';

const MAX_BODY = 20 * 1024 * 1024;
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function createStudioApi(opts) {
  const { root, projectsDir } = opts;
  const dataDir = opts.dataDir ?? path.join(root, '.studio');
  const git = new GitService({ ...opts, dataDir });
  const web = new GeminiWebSession({ dataDir, fetchImpl: opts.webFetchImpl, retries: opts.webRetries });

  let idfBuild = null; // one ESP-IDF build at a time
  let arduinoBuild = null; // one Arduino build at a time

  const routes = {
    'GET /capabilities': async () => ({ backend: true, version: 1 }),
    'GET /tools': async () => ({ tools: await listTools(root) }),
    'POST /tools': async ({ id, path: p }) => {
      setOverride(root, String(id), p ? String(p) : null);
      return { tools: await listTools(root) };
    },

    // Run the user's own, already installed ESP-IDF. No downloads. See server/idfBuild.mjs.
    // POST, not GET: this EXECUTES the user's export.sh (see idfInfo), so it must not be a plain
    // cross-site-triggerable read. All three IDF routes need the x-studio-request header and a loopback Host.
    'POST /idf/info': () => idfInfo(root, { projectsDir }),
    'POST /idf/path': async ({ path: p }) => {
      setIdfPath(root, p ? String(p) : null, projectsDir);
      return p ? idfInfo(root, { projectsDir }) : {};
    },
    'POST /idf/build': async ({ folder, folderPath, command, target, confirmed, stream }) => {
      if (stream) {
        const running = runningBuildSession();
        if (running) throw new Error(`An ESP-IDF build is already running (session ${running}).`);
        return startIdfBuild(root, projectsDir, { folder, folderPath, command, target, confirmed }, { dataDir });
      }
      if (idfBuild) throw new Error('An ESP-IDF build is already running.');
      idfBuild = new AbortController();
      try {
        return await runIdf(root, projectsDir, { folder, folderPath, command, target, confirmed }, { signal: idfBuild.signal });
      } finally {
        idfBuild = null;
      }
    },
    // Streaming progress: the next slice of the log plus the state. Offset-addressed, so a reconnect resumes.
    'GET /idf/build/progress': (_b, q) => buildProgress(q.get('session') ?? '', q.get('from') ?? '0'),
    // The full log of a build: from memory while it runs, from the copy on disk after it ends.
    'GET /idf/build/log': (_b, q) => buildLog(q.get('session') ?? '', dataDir),
    // The merged flash image of the last finished build, base64, for the firmware upload path. Reads files only.
    'POST /idf/image': async ({ folder, folderPath }) => {
      const r = readBuiltImage(projectsDir, folder, { folderPath, root, dataDir });
      return { fileName: r.fileName, base64: r.bytes.toString('base64'), parts: r.parts };
    },
    'POST /idf/cancel': ({ session }) => {
      if (session) return cancelBuild(session);
      idfBuild?.abort();
      return { canceled: Boolean(idfBuild) };
    },

    // Build a .ino with the user's own, already installed arduino-cli. No downloads. See server/arduinoBuild.mjs.
    // GET for the two reads (they only ask the toolchain what it is and what it can build); POST for a build, which
    // compiles the sketch's own code.
    'GET /arduino/info': () => arduinoInfo(root),
    'GET /arduino/boards': () => arduinoBoards(root),
    'POST /arduino/build': async ({ fqbn, sketchName, sketchText, sketchPath }) => {
      if (arduinoBuild) throw new Error('An Arduino build is already running.');
      arduinoBuild = new AbortController();
      try {
        return await runArduinoBuild(
          root,
          projectsDir,
          { fqbn, sketchName, sketchText, sketchPath },
          { dataDir, signal: arduinoBuild.signal },
        );
      } finally {
        arduinoBuild = null;
      }
    },

    'GET /git/auth': () => git.authStatus(),
    'POST /git/token': async ({ token, remember }) => {
      git.setToken(token ? String(token).trim() : null, Boolean(remember));
      return git.authStatus();
    },
    'POST /git/device/start': () => git.deviceStart(),
    'POST /git/device/poll': ({ deviceCode }) => git.devicePoll(String(deviceCode)),
    'POST /git/clone': ({ url, folder }) => git.clone(String(url), folder ? String(folder) : undefined),
    'GET /git/status': (_b, q) => git.status(q.get('folder') ?? ''),
    'POST /git/commit': ({ folder, message }) => git.commit(String(folder), String(message ?? '')),
    'POST /git/push': ({ folder }) => git.push(String(folder)),
    'POST /git/pull': ({ folder }) => git.pull(String(folder)),

    'GET /ai/web/status': () => ({ configured: web.configured() }),
    'POST /ai/web/config': ({ capture }) => {
      web.save(capture ? String(capture) : null);
      return { configured: web.configured() };
    },
    'POST /ai/web/generate': async ({ contents, systemInstruction }) => {
      const ok =
        Array.isArray(contents) && contents.length > 0 &&
        contents.every((c) => c && (c.role === 'user' || c.role === 'model') && Array.isArray(c.parts) && c.parts.every((p) => typeof p?.text === 'string'));
      if (!ok) throw new Error('Invalid conversation');
      return { text: await web.generate(contents, typeof systemInstruction === 'string' ? systemInstruction : '') };
    },

    'GET /projects': async () => {
      fs.mkdirSync(projectsDir, { recursive: true });
      const out = [];
      for (const e of fs.readdirSync(projectsDir, { withFileTypes: true })) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue;
        const hasProject = fs.existsSync(path.join(projectsDir, e.name, 'project.tcs'));
        out.push({ folder: e.name, hasProject, isRepo: fs.existsSync(path.join(projectsDir, e.name, '.git')) });
      }
      return { projects: out };
    },
    'GET /project': (_b, q) => {
      const file = path.join(safeFolder(projectsDir, q.get('folder') ?? ''), 'project.tcs');
      if (!fs.existsSync(file)) throw new Error('This folder has no project.tcs');
      return { project: JSON.parse(fs.readFileSync(file, 'utf8')) };
    },
    'POST /project': ({ folder, project }) => {
      if (!project || typeof project !== 'object') throw new Error('Missing project');
      const dir = safeFolder(projectsDir, String(folder));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'project.tcs'), JSON.stringify(project, null, 2) + '\n');
      return { saved: true };
    },
  };

  /** Connect/Node-style middleware. Calls next() for anything outside /__studio/. */
  return async function studioMiddleware(req, res, next) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/__studio/')) return next();

    const send = (status, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    // Block DNS-rebinding and cross-site calls: loopback Host + custom header (forces CORS preflight).
    if (!LOOPBACK.test(String(req.headers.host ?? '')) || req.headers['x-studio-request'] !== '1') {
      return send(403, { error: 'Forbidden' });
    }
    const handler = routes[`${req.method} ${url.pathname.slice('/__studio'.length)}`];
    if (!handler) return send(404, { error: 'Unknown endpoint' });

    try {
      let body = {};
      if (req.method === 'POST') {
        const chunks = [];
        let size = 0;
        for await (const c of req) {
          size += c.length;
          if (size > MAX_BODY) return send(413, { error: 'Request too large' });
          chunks.push(c);
        }
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      }
      send(200, (await handler(body, url.searchParams)) ?? {});
    } catch (e) {
      send(400, { error: e instanceof Error ? e.message : String(e) });
    }
  };
}
