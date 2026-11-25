// Real-Electron check of the camera permission rules (desktop/security.cjs + desktop/consent.cjs).
// Not part of `npm run gate` (it needs a display and the Electron binary). Run it by hand before a release:
//
//   cd desktop && npm install            # installs the Electron version pinned in desktop/package.json
//   xvfb-run -a desktop/node_modules/.bin/electron --no-sandbox scripts/electron-media-harness.cjs
//
// On a desktop with a display, drop `xvfb-run -a`. It uses Chromium's fake camera/microphone, so no hardware is needed.
// Exit code 0 = every case behaved as expected, 1 = a case differed.
const { app, BrowserWindow, session } = require('electron');
const http = require('node:http');
const path = require('node:path');
const { hardenSession } = require(path.resolve(__dirname, '../desktop/security.cjs'));
const { createConsentStore } = require(path.resolve(__dirname, '../desktop/consent.cjs'));

app.commandLine.appendSwitch('use-fake-device-for-media-stream');
const srv = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end('<html><body>x</body></html>'); }).listen(0, '127.0.0.1');

app.whenReady().then(async () => {
  const consent = createConsentStore();
  const origin = `http://127.0.0.1:${srv.address().port}`;
  hardenSession(session.defaultSession, () => [origin], consent);
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  await w.loadURL(`${origin}/`);
  const gum = (c) => `navigator.mediaDevices.getUserMedia(${c}).then(s=>{const r=s.getTracks().map(t=>t.kind).join('+'); s.getTracks().forEach(t=>t.stop()); return 'ok:'+r}).catch(e=>e.name)`;
  const cases = [];
  const check = async (label, js, expected) => {
    let got;
    try { got = await w.webContents.executeJavaScript(js); } catch (e) { got = `ERR ${e}`; }
    cases.push({ label, got, expected, pass: got === expected });
  };

  await check('no consent: video denied', gum('{video:true}'), 'NotAllowedError');
  consent.grant({ partId: 'cam1', deviceId: 'd', kind: 'video' });
  await check('video consent: audio denied', gum('{audio:true}'), 'NotAllowedError');
  await check('video consent: audio+video denied', gum('{audio:true,video:true}'), 'NotAllowedError');
  await check('video consent: video allowed once', gum('{video:true}'), 'ok:video');
  await check('single use: second video denied', gum('{video:true}'), 'NotAllowedError');

  consent.grant({ partId: 'mic1', deviceId: 'd', kind: 'audio' });
  await check('audio consent: video denied (video entry gone, audio is not video)', gum('{video:true}'), 'NotAllowedError');
  await check('audio consent: audio+video denied', gum('{audio:true,video:true}'), 'NotAllowedError');
  await check('audio consent: audio allowed once', gum('{audio:true}'), 'ok:audio');
  await check('single use: second audio denied', gum('{audio:true}'), 'NotAllowedError');

  for (const c of cases) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.label}  (got ${c.got}, expected ${c.expected})`);
  const bad = cases.filter((c) => !c.pass).length;
  console.log(bad === 0 ? 'HARNESS PASSED' : `HARNESS FAILED (${bad})`);
  srv.close();
  app.exit(bad === 0 ? 0 : 1);
});
