import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hostPrefs, resetHostPrefs, rememberHostDevice, exportHostDevices, importHostDevices, onHostDevicesChange, rememberedDevice, rememberedMic, rememberedSpeaker, isMissingDeviceError, isSavedDeviceMissing, missingDeviceMessage } from '../services/hostPrefs';
import { normalizeTcsProject } from '../services/exportService';

beforeEach(() => resetHostPrefs());

describe('device memory (saved with the project)', () => {
  it('is on by default (user decision), with pause on background also on', () => {
    expect(hostPrefs.rememberDevicePerProject).toBe(true);
    expect(hostPrefs.pauseOnBackground).toBe(true);
  });
  it('remembers camera, mic and speaker and exports them for the project file', () => {
    rememberHostDevice('camera', 'esp-1', { id: 'v2', label: 'USB cam' });
    rememberHostDevice('mic', 'mic-1', { id: 'a1', label: 'Desk mic' });
    rememberHostDevice('speaker', 'spk-1', { id: 'o3', label: 'Headphones' });
    expect(exportHostDevices()).toEqual({ camera: { 'esp-1': { id: 'v2', label: 'USB cam' } }, mic: { 'mic-1': { id: 'a1', label: 'Desk mic' } }, speaker: { 'spk-1': { id: 'o3', label: 'Headphones' } } });
  });
  it('exports nothing when nothing was chosen, and never stores the default device', () => {
    expect(exportHostDevices()).toBeUndefined();
    rememberHostDevice('camera', 'b', { id: 'default', label: 'Default camera' });
    rememberHostDevice('mic', 'm', { id: '', label: 'x' });
    expect(exportHostDevices()).toBeUndefined();
  });
  it('does not remember when the pref is turned off', () => {
    hostPrefs.rememberDevicePerProject = false;
    rememberHostDevice('camera', 'b', { id: 'v2', label: 'USB cam' });
    expect(exportHostDevices()).toBeUndefined();
  });
  it('notifies once per real change so the app can copy it into the project', () => {
    const fn = vi.fn(); const off = onHostDevicesChange(fn);
    rememberHostDevice('camera', 'b', { id: 'v2', label: 'USB cam' });
    rememberHostDevice('camera', 'b', { id: 'v2', label: 'USB cam' });
    expect(fn).toHaveBeenCalledTimes(1);
    rememberHostDevice('camera', 'b', { id: 'v3', label: 'Other' });
    expect(fn).toHaveBeenCalledTimes(2); off();
  });
  it('import replaces the memory, so a different project does not inherit the previous one', () => {
    rememberHostDevice('camera', 'old', { id: 'v1', label: 'Old' });
    importHostDevices({ camera: { b1: { id: 'v2', label: 'USB cam' } } });
    expect([...rememberedDevice.keys()]).toEqual(['b1']);
    importHostDevices(undefined);
    expect(rememberedDevice.size + rememberedMic.size + rememberedSpeaker.size).toBe(0);
  });
  it('import drops anything malformed or oversized and cannot be used for prototype tricks', () => {
    importHostDevices({ camera: { a: { id: 5, label: 'x' }, b: { id: 'ok', label: 'fine' }, c: null, d: { id: 'x'.repeat(600), label: 'l' }, e: { id: 'default', label: 'd' }, ['k'.repeat(300)]: { id: 'z', label: 'z' } }, mic: [1, 2], speaker: 'no', __proto__: { camera: {} } });
    expect([...rememberedDevice.entries()]).toEqual([['b', { id: 'ok', label: 'fine' }]]);
    expect(rememberedMic.size + rememberedSpeaker.size).toBe(0);
    importHostDevices('nonsense'); importHostDevices(null); importHostDevices([]);
    expect(exportHostDevices()).toBeUndefined();
    const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`p${i}`, { id: `i${i}`, label: 'l' }]));
    importHostDevices({ mic: many }); expect(rememberedMic.size).toBe(50);
  });
  it('travels through project load: normalizeTcsProject keeps hostDevices, ignores a non-object', () => {
    const base = { format: 'tarboush-project', version: 1, name: 'x', boards: [], fileGroups: {}, components: [], wires: [], activeBoardId: '' };
    expect(normalizeTcsProject({ ...base, hostDevices: { camera: { b1: { id: 'v2', label: 'USB cam' } } } }).project.hostDevices).toEqual({ camera: { b1: { id: 'v2', label: 'USB cam' } } });
    expect(normalizeTcsProject({ ...base, hostDevices: 'x' }).project.hostDevices).toBeUndefined();
    expect(normalizeTcsProject({ ...base, hostDevices: [] }).project.hostDevices).toBeUndefined();
  });
});

describe('a saved device that is gone', () => {
  it('is missing only when the browser lists devices and none matches; an empty list proves nothing', () => {
    const saved = { id: 'v2', label: 'USB cam' };
    expect(isSavedDeviceMissing(saved, [{ id: 'v1' }])).toBe(true);
    expect(isSavedDeviceMissing(saved, [{ id: 'v1' }, { id: 'v2' }])).toBe(false);
    expect(isSavedDeviceMissing(saved, [])).toBe(false);
    expect(isSavedDeviceMissing(undefined, [{ id: 'v1' }])).toBe(false);
  });
  it('recognises the browser errors for an absent device, and words the question plainly', () => {
    expect(isMissingDeviceError(Object.assign(new Error('x'), { name: 'OverconstrainedError' }))).toBe(true);
    expect(isMissingDeviceError(Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' }))).toBe(true);
    expect(isMissingDeviceError(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))).toBe(false);
    expect(missingDeviceMessage('camera', 'USB cam')).toBe('Your saved camera "USB cam" is not connected. Choose a camera again.');
  });
});
