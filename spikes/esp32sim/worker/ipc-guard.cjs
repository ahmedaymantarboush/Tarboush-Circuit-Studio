// Electron security checklist #17: only the app's own page may call our IPC handlers.
// https://www.electronjs.org/docs/latest/tutorial/security (item "Validate the sender of all IPC messages")
const ORIGIN = 'esp32sim-app://app/';
function isTrustedSender(event) {
  const f = event && event.senderFrame;
  return !!f && typeof f.url === 'string' && f.url.startsWith(ORIGIN);
}
module.exports = { isTrustedSender };
