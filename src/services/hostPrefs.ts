// User-changeable defaults for host devices. These are PROPOSED defaults, not decisions: change them here.
// Nothing here is persisted; they live for the session only (no storage in host modules).
export interface HostPrefs {
  /** Stop the camera when the app is backgrounded / the page is hidden. */
  pauseOnBackground: boolean;
  /** Pre-select the last device used for a board. Consent is still asked on every start. */
  rememberDevicePerProject: boolean;
  /** Microphone echo cancellation (reviewer: on by default, so a simulated speaker does not feed back into a simulated mic). */
  micEchoCancellation: boolean;
  /** Generic-model gain from host sample level to the simulated mic (a host mic has no calibrated SPL). */
  micGainDb: number;
  /** Global speaker mute: silences every host-backed speaker immediately. */
  speakerMuted: boolean;
}
const DEFAULTS: HostPrefs = { pauseOnBackground: true, rememberDevicePerProject: false, micEchoCancellation: true, micGainDb: 0, speakerMuted: false };
export const hostPrefs: HostPrefs = { ...DEFAULTS };
export function resetHostPrefs(): void {
  Object.assign(hostPrefs, DEFAULTS);
  rememberedDevice.clear();
  rememberedMic.clear();
}
/** boardId -> last chosen camera, session memory only. */
export const rememberedDevice = new Map<string, { id: string; label: string }>();
/** partId -> last chosen microphone, session memory only. */
export const rememberedMic = new Map<string, { id: string; label: string }>();
