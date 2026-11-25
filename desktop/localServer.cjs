// Loopback HTTP server for the desktop app: serves the built web app AND the studio backend (git, projects,
// toolchain discovery, AI web-session) from the same origin, so every feature works offline with no dev server.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { securityHeaders } = require('./security.cjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(webRoot, req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.statusCode = 400;
    return res.end('Bad request');
  }
  const rel = path.normalize(pathname).replace(/^([/\\])+/, '');
  let file = path.join(webRoot, rel || 'index.html');
  // Stay inside webRoot (no ../ escapes)
  if (file !== webRoot && !file.startsWith(webRoot + path.sep)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }
  try {
    if (fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  } catch {
    /* handled below */
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    res.setHeader('Content-Type', MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(data);
  });
}

/**
 * @param {{ webRoot: string, apiModulePath: string, apiOptions: object }} opts
 * @returns {Promise<{ server: http.Server, port: number, close: () => Promise<void> }>}
 */
async function startLocalServer({ webRoot, apiModulePath, apiOptions }) {
  const { createStudioApi } = await import(pathToFileURL(apiModulePath).href);
  const api = createStudioApi(apiOptions);
  const root = path.resolve(webRoot);
  const headers = Object.entries(securityHeaders());
  const server = http.createServer((req, res) => {
    for (const [k, v] of headers) res.setHeader(k, v);
    api(req, res, () => serveStatic(root, req, res));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    server,
    port: server.address().port,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

module.exports = { startLocalServer, serveStatic };
