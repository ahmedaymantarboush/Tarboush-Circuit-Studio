'use strict';
// A filesystem for isomorphic-git that cannot leave the chosen root, even through symlinks inside it.
// Reads that follow links must resolve inside the root. Writes, mkdir, unlink and so on are checked on the real path of
// the containing directory (and of the target when it exists), so a repository that contains a symlink to somewhere else
// cannot make a checkout write there.
const nodeFs = require('node:fs');
const path = require('node:path');

function createRootFs(root) {
  const rootReal = nodeFs.realpathSync(root);
  const outside = () => new Error('path is outside the project root');
  const inside = (p) => { const r = path.relative(rootReal, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

  const nearestRealPath = (p) => {
    let cur = p; const tail = [];
    for (;;) {
      try { return path.join(nodeFs.realpathSync(cur), ...tail); } catch (e) {
        if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
        const parent = path.dirname(cur);
        if (parent === cur) throw e;
        tail.unshift(path.basename(cur)); cur = parent;
      }
    }
  };
  const abs = (p) => {
    if (typeof p !== 'string' || p.includes('\0')) throw outside();
    const a = path.resolve(rootReal, p);
    if (!inside(a)) throw outside();
    return a;
  };
  // follow: the operation follows a final symlink (read/stat/write); otherwise it acts on the entry itself.
  const check = (p, follow) => {
    const a = abs(p);
    if (a === rootReal) return a;
    if (follow) { if (!inside(nearestRealPath(a))) throw outside(); } else if (!inside(nearestRealPath(path.dirname(a)))) throw outside();
    return a;
  };

  const P = nodeFs.promises;
  const promises = {
    readFile: (p, o) => { try { return P.readFile(check(p, true), o); } catch (e) { return Promise.reject(e); } },
    writeFile: (p, d, o) => { try { return P.writeFile(check(p, true), d, o); } catch (e) { return Promise.reject(e); } },
    unlink: (p) => { try { return P.unlink(check(p, false)); } catch (e) { return Promise.reject(e); } },
    readdir: (p, o) => { try { return P.readdir(check(p, true), o); } catch (e) { return Promise.reject(e); } },
    mkdir: (p, o) => { try { return P.mkdir(check(p, false), o); } catch (e) { return Promise.reject(e); } },
    rmdir: (p) => { try { return P.rmdir(check(p, false)); } catch (e) { return Promise.reject(e); } },
    stat: (p) => { try { return P.stat(check(p, true)); } catch (e) { return Promise.reject(e); } },
    lstat: (p) => { try { return P.lstat(check(p, false)); } catch (e) { return Promise.reject(e); } },
    readlink: (p, o) => { try { return P.readlink(check(p, false), o); } catch (e) { return Promise.reject(e); } },
    // The link itself must sit inside the root, and so must its target. Absolute targets are refused outright:
    // POSIX (/..., including bare '/', '//', '/.'), Windows drive-letter forms (absolute 'C:\...', and
    // drive-relative 'c:' / 'C:foo', which resolve against the process CWD, not the root) and UNC forms - a
    // checked-out link is only ever meaningful relative to the project. A relative target is walked component by component ('/' and
    // '\\' both separate, so a Windows-style '..\\..\\x' cannot slip through): every existing component is
    // resolved with realpath (a '..' then applies to the RESOLVED dir, so 'inlink/../x' with inlink -> outside
    // cannot collapse lexically), and every step must stay inside the root. Components past the first
    // non-existent one cannot be symlinks, so they apply lexically. (App operations through such a link are
    // blocked by the realpath checks anyway, but the link itself should never be created.)
    symlink: (target, p) => {
      try {
        const a = check(p, false);
        if (typeof target !== 'string' || target.includes('\0')) throw outside();
        if (path.isAbsolute(target) || /^[A-Za-z]:/.test(target) || target.startsWith('//') || target.startsWith('\\\\')) throw outside();
        const realDir = a === rootReal ? rootReal : nearestRealPath(path.dirname(a));
        let cur = realDir;
        let lexical = false; // past a non-existent component nothing can be a symlink any more
        for (const seg of target.split(/[\\/]+/)) {
          if (seg === '' || seg === '.') continue;
          cur = seg === '..' ? path.dirname(cur) : path.join(cur, seg);
          if (!lexical) {
            try { cur = nodeFs.realpathSync(cur); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; lexical = true; }
          }
          if (!inside(cur)) throw outside();
        }
        return P.symlink(target, a);
      } catch (e) { return Promise.reject(e); }
    },
    chmod: (p, m) => { try { return P.chmod(check(p, true), m); } catch (e) { return Promise.reject(e); } },
  };
  return { promises };
}

module.exports = { createRootFs };
