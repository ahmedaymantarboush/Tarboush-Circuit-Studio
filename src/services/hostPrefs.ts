// User-changeable defaults for host devices. These are PROPOSED defaults, not decisions: change them here.
// Nothing here is persisted; they live for the session only (no storage in host modules).
export interface HostPrefs {
  /** Stop the camera when the app is backgrounded / the page is hidden. */
  pauseOnBackground: boolean;
  /** Pre-select the last device used for a board. Consent is still asked on every start. */
  rememberDevicePerProject: boolean;
}
const DEFAULTS: HostPrefs = { pauseOnBackground: true, rememberDevicePerProject: false };
export const hostPrefs: HostPrefs = { ...DEFAULTS };
export function resetHostPrefs(): void {
  Object.assign(hostPrefs, DEFAULTS);
  rememberedDevice.clear();
}
/** boardId -> last chosen camera, session memory only. */
export const rememberedDevice = new Map<string, { id: string; label: string }>();
