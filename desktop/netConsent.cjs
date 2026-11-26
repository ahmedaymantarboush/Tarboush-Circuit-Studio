'use strict';
// Real Wi-Fi mode, slice 1: the native consent dialog, owned by the main process. `dialog` and `win` are injected, so this file
// has no electron import and is testable. Nothing here is wired or active. Design: docs/notes/wifi-real-mode-design.md 4.1 and 5.
//
// The renderer may only ASK for access (a list of origin strings). Main validates the strings with netPolicy, shows the CANONICAL
// origins in a native dialog the renderer cannot script, and creates a grant only when the user presses Allow. The default button is
// Cancel. Only one dialog is open at a time and the number of dialogs per minute is bounded, so a page cannot flood the user.

const policy = require('./netPolicy.cjs');

const TEXT = {
  en: {
    title: 'Allow real network for this session',
    confirm: 'This session will contact: {origins}. Methods: {methods}. Credentials: {creds}. This sends real requests. Even a GET can have effects on the service itself (logging, counters, actions triggered by a URL). Allow?',
    mutate: 'Also allow changes (POST, PUT, DELETE, MQTT publish) for {origin}',
    getOnly: 'GET only', creds: { none: 'none', some: 'yes ({labels})' },
    notSandboxed: 'This is process separation, not an OS sandbox. Real network mode has not been checked on this system.',
    allow: 'Allow', cancel: 'Cancel',
  },
  ar: {
    title: 'اسمح بالشبكة الحقيقية للجلسة دي',
    confirm: 'الجلسة دي هتكلّم: {origins}. الطرق: {methods}. بيانات الدخول: {creds}. ده بيبعت طلبات حقيقية. حتى طلب GET ممكن يعمل أثر على الخدمة نفسها (تسجيل، عدّادات، أو إجراء بيتفعّل من الرابط). تسمح؟',
    mutate: 'اسمح كمان بالتعديل (POST وPUT وDELETE ونشر MQTT) على {origin}',
    getOnly: 'GET بس', creds: { none: 'مفيش', some: 'أيوه ({labels})' },
    notSandboxed: 'ده فصل بين العمليات، مش صندوق حماية من النظام. وضع الشبكة الحقيقية لسه ما اتجرّبش على الجهاز ده.',
    allow: 'اسمح', cancel: 'إلغاء',
  },
};

const MAX_ORIGINS = 8;
const MAX_LABEL = 64;
const clean = (s) => String(s).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '?').slice(0, MAX_LABEL);

/** Validate a renderer REQUEST into canonical values. Throws on anything the policy would not accept. */
function normalizeRequest({ origins, mutateOrigins = [], credentials = null }) {
  if (!Array.isArray(origins) || origins.length === 0 || origins.length > MAX_ORIGINS) throw new Error('consent: 1 to 8 origins');
  const allow = policy.makeAllowlist(origins);
  const canon = allow.origins();
  const listed = new Set(canon);
  const mut = [];
  for (const o of mutateOrigins) {
    const p = policy.parseUrl(o, { allowPath: false });
    if (!p.ok || !listed.has(p.origin)) throw new Error('consent: a change origin must also be listed');
    if (!mut.includes(p.origin)) mut.push(p.origin);
  }
  let labels = null;
  if (credentials !== null) {
    if (!Array.isArray(credentials) || credentials.length < 1 || credentials.length > 8 || credentials.some((c) => typeof c !== 'string' || c.length === 0 || c.length > MAX_LABEL)) throw new Error('consent: 1 to 8 credential labels');
    labels = credentials.map(clean);
    if (new Set(labels).size !== labels.length) throw new Error('consent: credential labels must be distinct');
  }
  return { origins: canon, mutateOrigins: mut, credentials: labels };
}

/** The exact dialog content. Origins shown are the canonical ones, never the raw renderer strings. */
function buildConsentSpec(norm, lang = 'en') {
  const t = TEXT[lang] || TEXT.en;
  const methods = norm.mutateOrigins.length === 0 ? t.getOnly : `${t.getOnly}; ${norm.mutateOrigins.map((o) => t.mutate.replace('{origin}', o)).join('; ')}`;
  const creds = norm.credentials === null ? t.creds.none : t.creds.some.replace('{labels}', norm.credentials.join(', '));
  const message = t.confirm.replace('{origins}', norm.origins.join(', ')).replace('{methods}', methods).replace('{creds}', creds);
  return { type: 'warning', title: t.title, message: t.title, detail: `${message}\n\n${t.notSandboxed}`, buttons: [t.allow, t.cancel], defaultId: 1, cancelId: 1, noLink: true, allowIndex: 0 };
}

function createConsentService({ dialog, store, now = Date.now, maxPerMinute = 5 }) {
  let pending = false;
  const recent = [];
  return {
    /**
     * Ask the user. `ids` come from main (the validated session), never from the renderer. Resolves { granted, reason }.
     */
    async request({ win, ids, request, lang = 'en' }) {
      if (pending) return { granted: false, reason: 'a consent dialog is already open' };
      const t = now();
      while (recent.length && t - recent[0] > 60_000) recent.shift();
      if (recent.length >= maxPerMinute) return { granted: false, reason: 'too many consent requests' };
      if (!ids || ![ids.projectId, ids.boardId, ids.runId].every((v) => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(v))) return { granted: false, reason: 'bad ids from main' };
      let norm;
      try { norm = normalizeRequest(request); } catch (e) { return { granted: false, reason: String(e.message || e).slice(0, 200) }; }
      const spec = buildConsentSpec(norm, lang);
      const { allowIndex, ...opts } = spec;
      const ticket = store.ticket(ids);
      pending = true; recent.push(t);
      try {
        const res = await dialog.showMessageBox(win, opts);
        const response = res && typeof res === 'object' ? res.response : undefined;
        if (response !== allowIndex) return { granted: false, reason: 'the user did not allow' };
        // The user may take a while. If this run was revoked, stopped, its project closed or the app told to revoke everything
        // while the dialog was open, the answer no longer counts.
        if (!store.grantIfCurrent(ticket, { ...ids, origins: norm.origins, mutateOrigins: norm.mutateOrigins, credentials: norm.credentials })) return { granted: false, reason: 'access was revoked or the run stopped while the dialog was open' };
        return { granted: true, describe: store.describe(ids.projectId, ids.boardId, ids.runId) };
      } catch (e) {
        return { granted: false, reason: 'the dialog failed' };
      } finally { pending = false; }
    },
  };
}

module.exports = { normalizeRequest, buildConsentSpec, createConsentService, TEXT };
