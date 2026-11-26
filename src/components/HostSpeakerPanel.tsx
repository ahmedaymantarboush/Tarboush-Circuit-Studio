import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { startHostSpeaker, createOutputLimiter, createSpeakerPlayer, setHostSpeakerSink, listAudioOutputs, SPEAKER_RATE_HZ, HOST_CEILING_DBFS, type AudioOutput, type SpeakerBridge } from '../services/hostSpeaker';
import { hostPrefs, rememberedSpeaker, rememberHostDevice, isMissingDeviceError, isSavedDeviceMissing, missingDeviceMessage } from '../services/hostPrefs';
import { hostLive } from '../services/hostLive';

interface Props {
  partId: string;
  partName: string;
  /** Live numbers the simulated amp publishes (rmsDbfs, clipping, rateOutOfRange). */
  state?: Record<string, number | boolean>;
}

/**
 * "Use my speaker" for a simulated I2S amplifier. Output is capped at about -12 dBFS, fades in, can be muted, and is
 * only opened by this click (never by firmware). Stops on Stop, revoke, background (pref) or unmount.
 */
export const HostSpeakerPanel: React.FC<Props> = ({ partId, partName, state }) => {
  const handleRef = useRef<{ stop(): void } | null>(null);
  const playerRef = useRef<ReturnType<typeof createSpeakerPlayer> | null>(null);
  const [live, setLive] = useState(false);
  const [muted, setMuted] = useState(hostPrefs.speakerMuted);
  const [err, setErr] = useState('');
  const [outputs, setOutputs] = useState<AudioOutput[]>([]);
  const [deviceId, setDeviceId] = useState('default');
  const [missing, setMissing] = useState(false);
  const [micLive, setMicLive] = useState(false);

  const stopSpeaker = () => {
    setHostSpeakerSink(partId, null);
    playerRef.current?.stop();
    playerRef.current = null;
    handleRef.current?.stop();
    handleRef.current = null;
    setLive(false);
    setOutputs([]);
  };

  const startSpeaker = async (device?: AudioOutput) => {
    setErr('');
    const Ctx = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!Ctx) { setErr('No Web Audio in this environment'); return; }
    const saved = hostPrefs.rememberDevicePerProject ? rememberedSpeaker.get(partId) : undefined;
    const chosen = device ?? saved;
    try {
      const md0 = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
      if (!device && saved && typeof md0?.enumerateDevices === 'function' && isSavedDeviceMissing(saved, await listAudioOutputs(md0).catch(() => []))) { setMissing(true); setErr(missingDeviceMessage('speaker', saved.label)); return; }
      const bridge = (window as unknown as { tarboushDesktop?: { hostMedia?: SpeakerBridge } }).tarboushDesktop?.hostMedia;
      const h = await startHostSpeaker({
        bridge,
        part: { id: partId, name: partName },
        device: chosen ?? { id: 'default', label: 'Default speaker' },
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id as number),
        onStop: () => { playerRef.current?.stop(); playerRef.current = null; setHostSpeakerSink(partId, null); setLive(false); setOutputs([]); },
      });
      handleRef.current = h;
      const ctx = new Ctx();
      const player = createSpeakerPlayer({ ctx, limiter: createOutputLimiter({ muted: () => hostPrefs.speakerMuted }) });
      if (chosen && chosen.id !== 'default') void player.setSink(chosen.id).catch(() => setErr(!device && saved ? missingDeviceMessage('speaker', saved.label) : 'Could not switch the output device'));
      playerRef.current = player;
      setHostSpeakerSink(partId, player);
      setDeviceId(chosen?.id ?? 'default');
      setMissing(false);
      if (chosen) rememberHostDevice('speaker', partId, chosen);
      setLive(true);
      const md = navigator.mediaDevices;
      if (typeof md?.enumerateDevices === 'function') void listAudioOutputs(md).then(setOutputs).catch(() => setOutputs([]));
    } catch (e) {
      if (!device && saved && isMissingDeviceError(e)) { setMissing(true); setErr(missingDeviceMessage('speaker', saved.label)); return; }
      setErr(e instanceof Error ? e.message : 'Speaker unavailable');
    }
  };

  // Choosing another output ends the current one and asks again: each device needs its own consent.
  const pick = (id: string) => {
    const d = outputs.find((x) => x.id === id);
    if (!d || id === deviceId) return;
    stopSpeaker();
    void startSpeaker(d);
  };

  const toggleMute = () => { hostPrefs.speakerMuted = !hostPrefs.speakerMuted; setMuted(hostPrefs.speakerMuted); };

  useEffect(() => {
    const sync = () => { setMicLive(hostLive.list().some((d) => d.kind === 'audio')); setMuted(hostPrefs.speakerMuted); };
    sync();
    const un = hostLive.subscribe(sync);
    const onVis = () => { if (document.hidden && hostPrefs.pauseOnBackground) stopSpeaker(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { un(); document.removeEventListener('visibilitychange', onVis); stopSpeaker(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const rms = typeof state?.rmsDbfs === 'number' ? state.rmsDbfs : undefined;
  return (
    <div
      style={{ position: 'absolute', left: 0, top: '100%', marginTop: 20, width: 168, background: '#0b0e14', border: '1px solid var(--border-bright)', borderRadius: 8, padding: 6, fontSize: 10.5, color: '#cbd5e1', pointerEvents: 'auto' }}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      title={`MAX98357A: ${SPEAKER_RATE_HZ.min / 1000}-${SPEAKER_RATE_HZ.max / 1000} kHz. Host output is capped at ${HOST_CEILING_DBFS} dBFS.`}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
        {muted ? <VolumeX size={12} color="#94a3b8" /> : <Volume2 size={12} color={live ? '#f87171' : '#94a3b8'} />} {live ? 'Your speaker' : 'Silent (simulated)'}
      </div>
      {!live ? (
        <>
          <button className="btn btn-sm" onClick={() => { void startSpeaker(missing ? { id: 'default', label: 'Default speaker' } : undefined); }} style={{ minHeight: 32, marginTop: 4 }}>{missing ? 'Choose a speaker' : 'Use my speaker'}</button>
          <div style={{ color: '#94a3b8', marginTop: 4 }}>MAX98357A: 8-96 kHz. Volume is capped and fades in. You will be asked first.</div>
        </>
      ) : (
        <div style={{ marginTop: 4, display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
          {outputs.length > 1 && (
            <select aria-label="Speaker" value={deviceId} onChange={(e) => pick(e.target.value)} style={{ maxWidth: 100, fontSize: 10 }}>
              {outputs.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          )}
          <button className="btn btn-sm" onClick={toggleMute} style={{ minHeight: 28 }}>{muted ? 'Unmute' : 'Mute'}</button>
          <button className="btn btn-sm" onClick={stopSpeaker} style={{ minHeight: 28 }}>Stop speaker</button>
        </div>
      )}
      {live && <div className="mono" style={{ marginTop: 4, color: '#fca5a5' }}>{rms !== undefined && rms > -120 ? `output ${rms.toFixed(1)} dBFS (capped at ${HOST_CEILING_DBFS})` : 'waiting for the firmware to play audio'}</div>}
      {live && state?.rateOutOfRange === true && <div style={{ color: '#fbbf24', marginTop: 4 }}>Sample rate outside 8-96 kHz: the part plays silence.</div>}
      {live && micLive && <div style={{ color: '#fbbf24', marginTop: 4 }}>Your microphone is also live: sound can feed back. Echo cancellation is {hostPrefs.micEchoCancellation ? 'on' : 'off'}.</div>}
      {err && <div style={{ color: '#f87171', marginTop: 4 }}>{err}</div>}
    </div>
  );
};
