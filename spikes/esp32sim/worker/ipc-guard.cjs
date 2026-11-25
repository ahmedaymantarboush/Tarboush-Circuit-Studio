// Electron security checklist #17: only the app's own page may call our IPC handlers.
// https://www.electronjs.org/docs/latest/tutorial/security (item "Validate the sender of all IPC messages")
// Compares the frame's origin exactly; a URL prefix test would also accept look-alike hosts and is not an origin check.
const ORIGIN = 'esp32sim-app://app';
function isTrustedSender(event) {
  const f = event && event.senderFrame;
  return !!f && f.origin === ORIGIN;
}
module.exports = { isTrustedSender };
