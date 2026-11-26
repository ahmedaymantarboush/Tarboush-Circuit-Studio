// User-changeable defaults for host devices. These are PROPOSED defaults, not decisions: change them here.
// The prefs themselves live for the session. The device a user picked for a board or part is saved INSIDE the project
// (project.hostDevices, see exportHostDevices) so it comes back when the project is opened again. Consent is still asked on every start.
export interface HostPrefs {
  /** Stop the camera when the app is backgrounded / the page is hidden. */
  pauseOnBackground: boolean;
  /** Remember the chosen device per project and use it next time (user decision, Nov 26 2026: on). Consent is still asked on every start. */
  rememberDevicePerProject: boolean;
  /** Microphone echo cancellation (reviewer: on by default, so a simulated speaker does not feed back into a simulated mic). */
  micEchoCancellation: boolean;
  /** Generic-model gain from host sample level to the simulated mic (a host mic has no calibrated SPL). */
  micGainDb: number;
  /** Global speaker mute: silences every host-backed speaker immediately. */
  speakerMuted: boolean;
}
const DEFAULTS: HostPrefs = { pauseOnBackground: true, rememberDevicePerProject: true, micEchoCancellation: true, micGainDb: 0, speakerMuted: false };
export const hostPrefs: HostPrefs = { ...DEFAULTS };
export function resetHostPrefs(): void {
  Object.assign(hostPrefs, DEFAULTS);
  clearHostDevices();
}
export interface SavedDevice { id: string; label: string }
export type HostDeviceKind = 'camera' | 'mic' | 'speaker';
export interface HostDevicesJson { camera?: Record<string, SavedDevice>; mic?: Record<string, SavedDevice>; speaker?: Record<string, SavedDevice> }

/** boardId -> chosen camera. Saved with the project. */
export const rememberedDevice = new Map<string, SavedDevice>();
/** partId -> chosen microphone. Saved with the project. */
export const rememberedMic = new Map<string, SavedDevice>();
/** partId -> chosen speaker. Saved with the project. */
export const rememberedSpeaker = new Map<string, SavedDevice>();
const MEMORY: Record<HostDeviceKind, Map<string, SavedDevice>> = { camera: rememberedDevice, mic: rememberedMic, speaker: rememberedSpeaker };

const listeners = new Set<() => void>();
/** Called after any remembered device changes, so the app can copy it into the project. */
export function onHostDevicesChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
const emit = () => { for (const fn of [...listeners]) fn(); };

export function rememberHostDevice(kind: HostDeviceKind, key: string, dev: SavedDevice): void {
  if (!hostPrefs.rememberDevicePerProject || !dev.id || dev.id === 'default') return;
  const cur = MEMORY[kind].get(key);
  if (cur && cur.id === dev.id && cur.label === dev.label) return;
  MEMORY[kind].set(key, { id: dev.id, label: dev.label });
  emit();
}
export function clearHostDevices(): void { for (const m of Object.values(MEMORY)) m.clear(); }

/** The part of the project file that holds the choices, or undefined when there are none. */
export function exportHostDevices(): HostDevicesJson | undefined {
  const out: HostDevicesJson = {};
  for (const k of Object.keys(MEMORY) as HostDeviceKind[]) if (MEMORY[k].size) out[k] = Object.fromEntries(MEMORY[k]);
  return Object.keys(out).length ? out : undefined;
}

const MAX_PER_KIND = 50;
/** Replaces the remembered devices with what a project file holds. Anything that is not a short id and label is dropped. */
export function importHostDevices(raw: unknown): void {
  clearHostDevices();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  for (const k of Object.keys(MEMORY) as HostDeviceKind[]) {
    const group = (raw as Record<string, unknown>)[k];
    if (!group || typeof group !== 'object' || Array.isArray(group)) continue;
    let n = 0;
    for (const [key, v] of Object.entries(group as Record<string, unknown>)) {
      if (n >= MAX_PER_KIND) break;
      const d = v as { id?: unknown; label?: unknown } | null;
      if (key.length > 200 || !d || typeof d.id !== 'string' || typeof d.label !== 'string') continue;
      if (!d.id || d.id.length > 512 || d.label.length > 200 || d.id === 'default') continue;
      MEMORY[k].set(key, { id: d.id, label: d.label }); n++;
    }
  }
}

/** True when the browser says the requested device is not there (unplugged, or a different computer). */
export function isMissingDeviceError(e: unknown): boolean {
  const x = e as { name?: string; message?: string } | null;
  return !!x && (x.name === 'OverconstrainedError' || x.name === 'NotFoundError' || x.name === 'DevicesNotFoundError' || /requested device not found|device not found/i.test(String(x.message ?? '')));
}
export function missingDeviceMessage(what: 'camera' | 'microphone' | 'speaker', label: string): string {
  return `Your saved ${what}${label ? ` "${label}"` : ''} is not connected. Choose a ${what} again.`;
}
/** A saved device is missing when the browser lists devices of that kind and none has the saved id. An empty list (no permission yet) proves nothing. */
export function isSavedDeviceMissing(saved: SavedDevice | undefined, available: Array<{ id: string }>): boolean {
  return !!saved && available.length > 0 && !available.some((d) => d.id === saved.id);
}
