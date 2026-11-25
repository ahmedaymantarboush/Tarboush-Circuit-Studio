// IPC for host devices (camera and microphone, one kind per request). The renderer can only ASK; consent is created here after a native
// confirmation the page cannot draw or click. Kept free of `electron` imports (ipcMain, confirm, frame check injected).

const CHANNELS = {
  request: 'host-media:request',
  beat: 'host-media:beat',
  revoke: 'host-media:revoke',
};
const PHASE_KINDS = new Set(['video', 'audio', 'speaker']);

const str = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;

function registerHostMedia({ ipcMain, consent, confirm, isAppFrame, notifyRevoked }) {
  let asking = false;
  consent.onRevoke((e) => notifyRevoked?.(e));

  ipcMain.handle(CHANNELS.request, async (event, p) => {
    if (!isAppFrame(event)) return { granted: false };
    if (!p || typeof p !== 'object' || !PHASE_KINDS.has(p.kind) || !str(p.partId) || !str(p.deviceId) || !str(p.partName) || !str(p.deviceLabel)) {
      return { granted: false };
    }
    if (asking) return { granted: false };
    asking = true;
    try {
      const ok = await confirm({ partName: p.partName, deviceLabel: p.deviceLabel, kind: p.kind });
      if (!ok) return { granted: false };
      consent.grant({ partId: p.partId, deviceId: p.deviceId, kind: p.kind });
      // Speaker output has no permission request to consume the grant, so it goes live now (heartbeat and revoke apply).
      if (p.kind === 'speaker') consent.take('speaker');
      return { granted: true };
    } finally {
      asking = false;
    }
  });

  ipcMain.handle(CHANNELS.beat, (event, p) => (isAppFrame(event) && p && str(p.partId) && PHASE_KINDS.has(p.kind) ? consent.beat(p.partId, p.kind) : false));
  ipcMain.handle(CHANNELS.revoke, (event, p) => {
    if (isAppFrame(event) && p && str(p.partId) && PHASE_KINDS.has(p.kind)) consent.revoke(p.partId, p.kind);
    return true;
  });
}

module.exports = { registerHostMedia, CHANNELS };
