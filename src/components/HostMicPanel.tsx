import React, { useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import { startHostMic, listAudioInputs, type AudioInput, type HostMicHandle, type MicBridge } from '../services/hostMic';
import { captureToRing } from '../services/hostAudioCapture';
import { createAudioRing, setHostAudioSource, INMP441_RATE_HZ } from '../services/hostAudio';
import { hostPrefs, rememberedMic, rememberHostDevice, isMissingDeviceError, isSavedDeviceMissing, missingDeviceMessage } from '../services/hostPrefs';

interface Props {
  partId: string;
  partName: string;
  /** Live numbers the simulated mic publishes (levelDbfs, hostMic). */
  state?: Record<string, number | boolean>;
}

/**
 * "Use my microphone" for a simulated I2S microphone. The mic is opened only by this click (never by firmware), is
 * limited to what the INMP441 does, asks natively each time, and stops on Stop, unplug, revoke, background (pref) or unmount.
 */
export const HostMicPanel: React.FC<Props> = ({ partId, partName, state }) => {
  const handleRef = useRef<HostMicHandle | null>(null);
  const stopCaptureRef = useRef<(() => void) | null>(null);
  const [live, setLive] = useState(false);
  const [err, setErr] = useState('');
  const [inputs, setInputs] = useState<AudioInput[]>([]);
  const [deviceId, setDeviceId] = useState('default');
  const [missing, setMissing] = useState(false);

  const stopMic = () => {
    stopCaptureRef.current?.();
    stopCaptureRef.current = null;
    handleRef.current?.stop();
    handleRef.current = null;
    setHostAudioSource(partId, null);
    setLive(false);
    setInputs([]);
  };

  const startMic = async (device?: AudioInput) => {
    setErr('');
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) { setErr('No microphone API in this environment'); return; }
    const saved = hostPrefs.rememberDevicePerProject ? rememberedMic.get(partId) : undefined;
    const chosen = device ?? saved;
    try {
      if (!device && saved && isSavedDeviceMissing(saved, await listAudioInputs(md).catch(() => []))) { setMissing(true); setErr(missingDeviceMessage('microphone', saved.label)); return; }
      const bridge = (window as unknown as { tarboushDesktop?: { hostMedia?: MicBridge } }).tarboushDesktop?.hostMedia;
      const h = await startHostMic({
        bridge,
        mediaDevices: md,
        part: { id: partId, name: partName },
        device: chosen ?? { id: 'default', label: 'Default microphone' },
        echoCancellation: hostPrefs.micEchoCancellation,
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id as number),
      });
      handleRef.current = h;
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) { h.stop(); setErr('No Web Audio in this environment'); return; }
      const ring = createAudioRing({});
      stopCaptureRef.current = captureToRing(h.stream, ring, new Ctx());
      setHostAudioSource(partId, { source: ring, gainDb: () => hostPrefs.micGainDb });
      h.stream.getAudioTracks()[0]?.addEventListener?.('ended', () => { stopMic(); });
      setDeviceId(chosen?.id ?? 'default');
      setMissing(false);
      if (chosen) rememberHostDevice('mic', partId, chosen);
      setLive(true);
      void listAudioInputs(md).then(setInputs).catch(() => setInputs([]));
    } catch (e) {
      if (!device && saved && isMissingDeviceError(e)) { setMissing(true); setErr(missingDeviceMessage('microphone', saved.label)); return; }
      setErr(e instanceof Error ? e.message : 'Microphone unavailable');
    }
  };

  // Choosing another microphone ends the stream and asks again: each device needs its own consent.
  const pick = (id: string) => {
    const d = inputs.find((x) => x.id === id);
    if (!d || id === deviceId) return;
    stopMic();
    void startMic(d);
  };

  useEffect(() => {
    const onVis = () => { if (document.hidden && hostPrefs.pauseOnBackground) stopMic(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); stopMic(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const level = typeof state?.levelDbfs === 'number' ? state.levelDbfs : undefined;
  return (
    <div
      style={{ position: 'absolute', left: 0, top: '100%', marginTop: 20, width: 168, background: '#0b0e14', border: '1px solid var(--border-bright)', borderRadius: 8, padding: 6, fontSize: 10.5, color: '#cbd5e1', pointerEvents: 'auto' }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      title="INMP441 limits: 7.8-50 kHz word select, 24-bit, mono, about 15 kHz bandwidth"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
        <Mic size={12} color={live ? '#f87171' : '#94a3b8'} /> {live ? 'Your microphone' : 'Simulated sound'}
      </div>
      {!live ? (
        <>
          <button className="btn btn-sm" onClick={() => { void startMic(missing ? { id: 'default', label: 'Default microphone' } : undefined); }} style={{ minHeight: 32, marginTop: 4 }}>{missing ? 'Choose a microphone' : 'Use my microphone'}</button>
          <div style={{ color: '#94a3b8', marginTop: 4 }}>INMP441: {INMP441_RATE_HZ.min / 1000}-{INMP441_RATE_HZ.max / 1000} kHz, 24-bit, mono. You will be asked first.</div>
        </>
      ) : (
        <div style={{ marginTop: 4, display: 'flex', gap: 4, alignItems: 'center' }}>
          {inputs.length > 1 && (
            <select aria-label="Microphone" value={deviceId} onChange={(e) => pick(e.target.value)} style={{ maxWidth: 100, fontSize: 10 }}>
              {inputs.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          )}
          <button className="btn btn-sm" onClick={stopMic} style={{ minHeight: 28 }}>Stop microphone</button>
        </div>
      )}
      {live && <div className="mono" style={{ marginTop: 4, color: '#fca5a5' }}>{level !== undefined ? `level ${level.toFixed(1)} dBFS` : 'waiting for the firmware to read I2S'}</div>}
      {err && <div style={{ color: '#f87171', marginTop: 4 }}>{err}</div>}
    </div>
  );
};
