import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import type { BoardCameraConfig, CameraSpec } from '../types/circuit';
import type { CameraVisualState } from '../simulation/camera';
import { createVideoGrabber } from '../services/hostFrameCanvas';
import { setHostFrameSource } from '../services/hostFrames';
import { hostPrefs, rememberedDevice, rememberHostDevice, isMissingDeviceError, isSavedDeviceMissing, missingDeviceMessage } from '../services/hostPrefs';
import { startHostCamera, listVideoInputs, type VideoInput, maxFpsFor, type HostCameraHandle, type HostMediaBridge } from '../services/hostCamera';

interface Props {
  spec: CameraSpec;
  boardId?: string;
  boardName?: string;
  state?: CameraVisualState;
  config?: BoardCameraConfig;
}

/** Live view of the board's camera: what it sees (test pattern / picture / your webcam) plus what the firmware asked for. */
export const CameraPreview: React.FC<Props> = ({ spec, state, config, boardId = 'board', boardName = 'Camera' }) => {
  const source = config?.source ?? 'pattern';
  const on = Boolean(state?.initialized);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState('');

  // The real camera is opened ONLY by an explicit click on "Use my camera" (never because firmware initialised the
  // sensor), is limited to what the sensor can do, and stops when the sensor powers down, the page is hidden, or this
  // preview goes away.
  const handleRef = useRef<HostCameraHandle | null>(null);
  const [live, setLive] = useState<{ maxFps: number; size: { width: number; height: number } } | null>(null);

  const grabRef = useRef<ReturnType<typeof createVideoGrabber> | null>(null);
  const rafRef = useRef(0);

  const stopCamera = () => {
    grabRef.current?.stop();
    grabRef.current = null;
    setHostFrameSource(boardId, null);
    handleRef.current?.stop();
    handleRef.current = null;
    setLive(null);
    setInputs([]);
  };

  // Choosing another camera ends the current stream and asks again: each device needs its own consent.
  const pickDevice = (id: string) => {
    const d = inputs.find((x) => x.id === id);
    if (!d || id === deviceId) return;
    stopCamera();
    void startCamera(d);
  };

  const [inputs, setInputs] = useState<VideoInput[]>([]);
  const [deviceId, setDeviceId] = useState('default');
  const [missing, setMissing] = useState(false);

  const startCamera = async (device?: VideoInput) => {
    setCamError('');
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) { setCamError('No camera API in this environment'); return; }
    const saved = hostPrefs.rememberDevicePerProject ? rememberedDevice.get(boardId) : undefined;
    const chosen = device ?? saved;
    try {
      // A saved camera that is no longer connected is never swapped for another one silently: ask again.
      if (!device && saved && isSavedDeviceMissing(saved, await listVideoInputs(md).catch(() => []))) { setMissing(true); setCamError(missingDeviceMessage('camera', saved.label)); return; }
      const bridge = (window as unknown as { tarboushDesktop?: { hostMedia?: HostMediaBridge } }).tarboushDesktop?.hostMedia;
      const h = await startHostCamera({
        bridge,
        mediaDevices: md,
        part: { id: boardId, name: boardName },
        device: chosen ?? { id: 'default', label: 'Default camera' },
        sensor: spec.sensor,
        size: { width: 640, height: 480 },
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id as number),
      });
      handleRef.current = h;
      if (videoRef.current) videoRef.current.srcObject = h.stream;
      h.stream.getVideoTracks()[0]?.addEventListener?.('ended', () => h.onEnded?.());
      setMissing(false);
      setDeviceId(chosen?.id ?? 'default');
      if (chosen) rememberHostDevice('camera', boardId, chosen);
      setLive({ maxFps: h.maxFps, size: h.size });
      // Ids and labels are only available after the first consent.
      void listVideoInputs(md).then(setInputs).catch(() => setInputs([]));
    } catch (e) {
      if (!device && saved && isMissingDeviceError(e)) { setMissing(true); setCamError(missingDeviceMessage('camera', saved.label)); return; }
      setCamError(e instanceof Error ? e.message : 'Camera unavailable');
    }
  };

  // Poll-free cleanup hooks.
  useEffect(() => {
    if (live && (!on || source !== 'webcam')) stopCamera();
  }, [on, source, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onVis = () => { if (document.hidden && hostPrefs.pauseOnBackground) stopCamera(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { document.removeEventListener('visibilitychange', onVis); stopCamera(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const video = videoRef.current;
    if (!live || !video || !handleRef.current) return;
    video.srcObject = handleRef.current.stream;
    // Feed frames to the board's camera: in memory only, at the sensor's size and frame rate.
    const grabber = createVideoGrabber(video, live.maxFps);
    grabRef.current = grabber;
    setHostFrameSource(boardId, grabber);
    const loop = () => { grabber.tick(); rafRef.current = requestAnimationFrame(loop); };
    rafRef.current = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(rafRef.current); };
  }, [live, boardId]);

  const w = 168;
  const h = 126;
  return (
    <div
      style={{ position: 'absolute', left: '100%', top: 0, marginLeft: 12, width: w, background: 'var(--code-bg)', border: '1px solid var(--border-bright)', borderRadius: 8, overflow: 'hidden', boxShadow: '0 8px 20px rgba(0,0,0,0.45)', pointerEvents: 'auto' }}
      onMouseDown={(e) => e.stopPropagation()}
      title={`${spec.sensor} on this board. Set what it sees in Board settings → Camera.`}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', fontSize: 11, fontWeight: 700, background: 'var(--bg-elevated)' }}>
        <Camera size={12} color={on ? '#4ade80' : '#94a3b8'} /> {spec.sensor}
        <span style={{ marginLeft: 'auto', color: on ? 'var(--syn-ok)' : 'var(--text-muted)' }}>{on ? 'ON' : 'OFF'}</span>
      </div>

      <div style={{ position: 'relative', width: w, height: h, background: 'var(--code-bg)' }}>
        {on && source === 'image' && config?.imageDataUrl && (
          <img src={config.imageDataUrl} alt="camera scene" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        )}
        {on && source === 'webcam' && (
          <>
            <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', display: live ? 'block' : 'none' }} />
            {!live && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 8, textAlign: 'center', fontSize: 11, color: '#94a3b8' }}>
                <button className="btn btn-sm" onClick={() => { void startCamera(missing ? { id: 'default', label: 'Default camera' } : undefined); }} style={{ minHeight: 32 }}>{missing ? 'Choose a camera' : 'Use my camera'}</button>
                <span>{spec.sensor} limit: up to 640×480 @ {maxFpsFor(spec.sensor, 640, 480)} fps here. You will be asked first.</span>
              </div>
            )}
            {live && inputs.length > 1 && (
              <select aria-label="Camera" value={deviceId} onChange={(e) => pickDevice(e.target.value)} style={{ position: 'absolute', left: 4, bottom: 4, maxWidth: 110, fontSize: 11 }}>
                {inputs.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            )}
            {live && (
              <button className="btn btn-sm" onClick={stopCamera} style={{ position: 'absolute', right: 4, top: 4, minHeight: 28 }}>Stop camera</button>
            )}
          </>
        )}
        {on && (source === 'pattern' || (source === 'image' && !config?.imageDataUrl)) && (
          <svg width={w} height={h} viewBox="0 0 168 126" style={{ display: 'block' }}>
            <defs>
              <linearGradient id="tcs-cam-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1e3a5f" /><stop offset="1" stopColor="#f59e0b" /></linearGradient>
            </defs>
            <rect width={168} height={126} fill="url(#tcs-cam-sky)" />
            <circle cx={118} cy={38} r={14} fill="#fde68a" />
            <path d="M0 96 L40 62 L72 86 L110 52 L168 92 V126 H0Z" fill="#0f172a" />
            <rect x={0} y={108} width={168} height={18} fill="#14532d" />
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <rect key={i} x={i * 24} y={0} width={12} height={6} fill={['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f'][i]} />
            ))}
            <text x={6} y={22} fontSize={9} fill="#e2e8f0" fontFamily="monospace">TEST PATTERN</text>
          </svg>
        )}
        {!on && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 10, fontSize: 11, color: 'var(--text-faint)' }}>
            {state?.error ? <span style={{ color: 'var(--syn-err)' }}>{state.error}</span> : 'Sensor powered down — firmware has not called esp_camera_init()'}
          </div>
        )}
        {on && state && state.frames > 0 && <div key={state.frames} className="cam-flash" />}
        {camError && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', color: 'var(--syn-err)', fontSize: 11, padding: '2px 6px' }}>{camError}</div>}
      </div>

      <div className="mono" style={{ padding: '4px 8px', fontSize: 11, lineHeight: 1.45, color: 'var(--syn-text)' }}>
        {live && <div style={{ color: 'var(--syn-err)' }}>real camera · {live.size.width}×{live.size.height} @ ≤{live.maxFps} fps</div>}
        {on && state ? (
          <>
            <div>{state.width}×{state.height} {state.format}{state.format === 'JPEG' ? ` · q${state.quality}` : ''}</div>
            <div>≤{maxFpsFor(spec.sensor, state.width, state.height)} fps ({spec.sensor} limit)</div>
            <div>frames #{state.frames}{state.lastFrameBytes ? ` · last ${(state.lastFrameBytes / 1024).toFixed(1)} KB` : ''}</div>
            <div>buffers held {state.outstanding}/{state.buffers ?? '?'}</div>
            <div style={{ color: 'var(--text-faint)' }}>{source === 'pattern' ? 'test pattern' : source === 'image' ? 'your picture' : 'host camera'}: no lens, exposure or noise model</div>
            {state.conflictPins?.length ? (
              <div style={{ color: 'var(--syn-err)' }}>
                GPIO{state.conflictPins.join(', GPIO')} {state.conflictPins.length > 1 ? 'are' : 'is'} owned by the camera: the sketch's writes there do nothing
              </div>
            ) : null}
            {state.error && <div style={{ color: 'var(--syn-err)' }}>{state.error}</div>}
          </>
        ) : (
          <div style={{ color: 'var(--text-faint)' }}>no stream</div>
        )}
      </div>
    </div>
  );
};
