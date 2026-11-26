'use strict';
// Real Wi-Fi mode, slice 1: session grants and request limits, held in the main process. Pure: no electron, no sockets, no timers
// of its own (the caller drives sweep()). Nothing here is wired or active. Design: docs/notes/wifi-real-mode-design.md 4.1, 4.5, 4.8.
//
// A grant is bound to (project id, board id, run id). Another project, board or run is never covered by it. It is created only by
// grant(), which the main process calls after the native consent dialog (netConsent.cjs); a renderer message, a project file or any
// flag in a request never creates one, because begin() takes no grant data from its caller.

const policy = require('./netPolicy.cjs');

const LIMITS = Object.freeze({
  activeGlobal: 4, activePerBoard: 2, perMinutePerProject: 60, burstPerProject: 10,
  requestBodyBytes: 256 * 1024, responseBytes: 1024 * 1024, requestMs: 10_000, hiddenRevokeMs: 5 * 60_000, maxRedirects: 3,
});

const fail = (reason, code) => ({ ok: false, reason, code });
const keyOf = (projectId, boardId, runId) => `${projectId}\u0000${boardId}\u0000${runId}`;
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(v);

function createGrantStore({ now = Date.now, limits = LIMITS } = {}) {
  const grants = new Map();
  const active = new Map();
  /** Token buckets per PROJECT id, not per run: a new run does not get a fresh budget. */
  const buckets = new Map();
  const revokeListeners = [];
  // Revocation generations. A ticket taken before a slow step (the consent dialog) is honoured afterwards only if no revoke, stop,
  // project close, quit or hidden-window sweep happened in between, even when there was nothing to revoke at that moment.
  let allGen = 0;
  const projGen = new Map();
  const runGen = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  let nextId = 1;
  let hiddenSince = null;

  const bucketFor = (projectId) => {
    let b = buckets.get(projectId);
    if (!b) { b = { tokens: limits.burstPerProject, last: now() }; buckets.set(projectId, b); }
    const t = now();
    if (t > b.last) { // a clock that goes backwards neither adds tokens nor moves the reference point back
      b.tokens = Math.min(limits.burstPerProject, b.tokens + ((t - b.last) * limits.perMinutePerProject) / 60_000);
      b.last = t;
    }
    return b;
  };
  function abortWhere(pred) {
    const hit = [];
    for (const [id, a] of active) if (pred(a)) hit.push([id, a]);
    for (const [id, a] of hit) { active.delete(id); try { a.abort(); } catch { /* an abort callback must never stop a revoke */ } }
    return hit.length;
  }
  function notify(info) { for (const l of revokeListeners) { try { l(info); } catch { /* listener errors never block a revoke */ } } }

  const store = {
    /**
     * Record what the user confirmed in the native dialog. `origins` is the exact list, `mutateOrigins` the subset that may change
     * things (POST, PUT, PATCH, DELETE, MQTT publish), `credentials` null or an array of credential labels (never the secrets).
     */
    grant({ projectId, boardId, runId, origins, mutateOrigins = [], credentials = null }) {
      if (!isId(projectId) || !isId(boardId) || !isId(runId)) throw new Error('grant: projectId, boardId and runId are required');
      const allow = policy.makeAllowlist(origins);
      if (allow.origins().length === 0) throw new Error('grant: at least one origin');
      const listed = new Set(allow.origins());
      const mutate = new Set();
      for (const o of mutateOrigins) {
        const p = policy.parseUrl(o, { allowPath: false });
        if (!p.ok || !listed.has(p.origin)) throw new Error('grant: a change grant must name an origin that is also in the allowlist');
        mutate.add(p.origin);
      }
      // null means no credentials. A credentials grant names 1 to 8 distinct, non-empty labels; an empty list is refused, never read as "any".
      if (credentials !== null && (!Array.isArray(credentials) || credentials.length < 1 || credentials.length > 8 || credentials.some((c) => typeof c !== 'string' || c.length < 1 || c.length > 64) || new Set(credentials).size !== credentials.length)) throw new Error('grant: bad credential labels');
      grants.set(keyOf(projectId, boardId, runId), { projectId, boardId, runId, allow, mutate, credentials: credentials === null ? null : new Set(credentials) });
    },
    /** Take a ticket for a run before something slow (the native dialog). */
    ticket({ projectId, boardId, runId }) {
      const key = keyOf(projectId, boardId, runId);
      return { projectId, boardId, runId, all: allGen, proj: projGen.get(projectId) || 0, run: runGen.get(key) || 0 };
    },
    ticketCurrent(t) {
      return !!t && t.all === allGen && t.proj === (projGen.get(t.projectId) || 0) && t.run === (runGen.get(keyOf(t.projectId, t.boardId, t.runId)) || 0);
    },
    /** Create the grant only if the ticket is still current. Returns whether it was created. */
    grantIfCurrent(t, g) {
      if (!store.ticketCurrent(t)) return false;
      if (g.projectId !== t.projectId || g.boardId !== t.boardId || g.runId !== t.runId) return false;
      store.grant(g);
      return true;
    },
    has(projectId, boardId, runId) { return grants.has(keyOf(projectId, boardId, runId)); },
    /** What the grant covers, for the UI. Never contains credentials. */
    describe(projectId, boardId, runId) {
      const g = grants.get(keyOf(projectId, boardId, runId));
      return g ? { origins: g.allow.origins(), mutateOrigins: [...g.mutate], credentialLabels: g.credentials ? [...g.credentials] : [] } : null;
    },
    /**
     * Admit one request. Returns { ok:true, id, url, method, headers, deadlineMs } and counts it as active until end(id), or a refusal.
     * `abort` is called when the grant is revoked, the run stops or the app quits.
     */
    begin({ projectId, boardId, runId, method, url, headers = {}, bodyBytes = 0, credentialLabel, abort }) {
      if (typeof abort !== 'function') return fail('abort callback required', 'bad-request');
      store.sweep();
      const g = grants.get(keyOf(projectId, boardId, runId));
      if (!g) return fail('no access granted for this project, board and run', 'no-grant');
      const u = g.allow.check(url);
      if (!u.ok) return fail(u.reason, 'blocked');
      const m = policy.checkMethod(method, { mutateGranted: g.mutate.has(u.origin) });
      if (!m.ok) return fail(m.reason, 'blocked');
      // A credential header names the credential it uses by label. The label must be one the user saw in the dialog.
      const labelOk = typeof credentialLabel === 'string' && g.credentials !== null && g.credentials.has(credentialLabel);
      const h = policy.checkHeaders(headers, { credentialsGranted: labelOk });
      if (!h.ok) return fail(h.reason, 'blocked');
      if (credentialLabel !== undefined && !labelOk) return fail('credential label is not part of this grant', 'blocked');
      if (!Number.isInteger(bodyBytes) || bodyBytes < 0 || bodyBytes > limits.requestBodyBytes) return fail('request body over 256 KiB', 'too-large');
      if (method === 'GET' && bodyBytes !== 0) return fail('a GET carries no body', 'blocked');
      if (active.size >= limits.activeGlobal) return fail('too many requests at once', 'busy');
      let perBoard = 0;
      for (const a of active.values()) if (a.projectId === projectId && a.boardId === boardId) perBoard++;
      if (perBoard >= limits.activePerBoard) return fail('too many requests at once for this board', 'busy');
      const b = bucketFor(projectId);
      if (b.tokens < 1) return fail('request rate limit for this project', 'rate');
      b.tokens -= 1;
      const id = nextId++;
      active.set(id, { key: keyOf(projectId, boardId, runId), projectId, boardId, abort });
      return { ok: true, id, url: u, method, headers: h.headers, deadlineMs: limits.requestMs };
    },
    end(id) { active.delete(id); },
    activeCount() { return active.size; },
    /** Revoke one grant (a stopped run) and abort what it has in flight. */
    revokeRun(projectId, boardId, runId) {
      const key = keyOf(projectId, boardId, runId);
      bump(runGen, key);
      const had = grants.delete(key);
      const n = abortWhere((a) => a.key === key);
      if (had || n) notify({ projectId, boardId, runId, aborted: n });
    },
    revokeProject(projectId) {
      bump(projGen, projectId);
      let had = false;
      for (const [k, g] of [...grants]) if (g.projectId === projectId) { grants.delete(k); had = true; }
      const n = abortWhere((a) => a.projectId === projectId);
      if (had || n) notify({ projectId, aborted: n });
    },
    revokeAll() {
      allGen++;
      const had = grants.size > 0;
      grants.clear();
      const n = abortWhere(() => true);
      if (had || n) notify({ all: true, aborted: n });
    },
    /** The window was hidden / shown. After 5 minutes hidden, everything is revoked (also when it is shown again too late). */
    setHidden(hidden) {
      if (hidden) { if (hiddenSince === null) hiddenSince = now(); return; }
      store.sweep();
      hiddenSince = null;
    },
    sweep() {
      if (hiddenSince !== null && now() - hiddenSince > limits.hiddenRevokeMs) { store.revokeAll(); return true; }
      return false;
    },
    onRevoke(fn) { revokeListeners.push(fn); },
  };
  return store;
}

module.exports = { createGrantStore, LIMITS };
