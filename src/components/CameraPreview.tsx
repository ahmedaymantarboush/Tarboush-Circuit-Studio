import React, { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import type { BoardCameraConfig, CameraSpec } from '../types/circuit';
import type { CameraVisualState } from '../simulation/camera';

interface Props {
  spec: CameraSpec;
  state?: CameraVisualState;
  config?: BoardCameraConfig;
}

/** Live view of the board's camera: what it sees (test pattern / picture / your webcam) plus what the firmware asked for. */
export const CameraPreview: React.FC<Props> = ({ spec, state, config }) => {
  const source = config?.source ?? 'pattern';
  const on = Boolean(state?.initialized);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState('');

  // The webcam is opened only while the firmware has the camera initialised (like a powered-up sensor).
  useEffect(() => {
    if (source !== 'webcam' || !on) {
      setCamError('');
      return undefined;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!md?.getUserMedia) {
      setCamError('No webcam API in this environment');
      return undefined;
    }
    md.getUserMedia({ video: { width: 640, height: 480 } })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
        setCamError('');
      })
      .catch((e: unknown) => {
        if (!cancelled) setCamError(e instanceof Error ? e.message : 'Webcam unavailable');
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [source, on]);

  const w = 168;
  const h = 126;
  return (
    <div
      style={{ position: 'absolute', left: '100%', top: 0, marginLeft: 12, width: w, background: 'var(--code-bg)', border: '1px solid var(--border-bright)', borderRadius: 8, overflow: 'hidden', boxShadow: '0 8px 20px rgba(0,0,0,0.45)', pointerEvents: 'auto' }}
      onMouseDown={(e) => e.stopPropagation()}
      title={`${spec.sensor} on this board. Set what it sees in Board settings → Camera.`}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px', fontSize: 10.5, fontWeight: 700, background: 'var(--bg-elevated)' }}>
        <Camera size={12} color={on ? '#4ade80' : '#94a3b8'} /> {spec.sensor}
        <span style={{ marginLeft: 'auto', color: on ? 'var(--syn-ok)' : 'var(--text-muted)' }}>{on ? 'ON' : 'OFF'}</span>
      </div>

      <div style={{ position: 'relative', width: w, height: h, background: 'var(--code-bg)' }}>
        {on && source === 'image' && config?.imageDataUrl && (
          <img src={config.imageDataUrl} alt="camera scene" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        )}
        {on && source === 'webcam' && (
          <video ref={videoRef} autoPlay muted playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 10, fontSize: 10.5, color: 'var(--text-faint)' }}>
            {state?.error ? <span style={{ color: 'var(--syn-err)' }}>{state.error}</span> : 'Sensor powered down — firmware has not called esp_camera_init()'}
          </div>
        )}
        {on && state && state.frames > 0 && <div key={state.frames} className="cam-flash" />}
        {camError && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.7)', color: 'var(--syn-err)', fontSize: 10, padding: '2px 6px' }}>{camError}</div>}
      </div>

      <div className="mono" style={{ padding: '4px 8px', fontSize: 10, lineHeight: 1.45, color: 'var(--syn-text)' }}>
        {on && state ? (
          <>
            <div>{state.width}×{state.height} {state.format} · q{state.quality}</div>
            <div>frames #{state.frames}{state.lastFrameBytes ? ` · last ${(state.lastFrameBytes / 1024).toFixed(1)} KB` : ''}{state.outstanding ? ` · ${state.outstanding} held` : ''}</div>
            {state.error && <div style={{ color: 'var(--syn-err)' }}>{state.error}</div>}
          </>
        ) : (
          <div style={{ color: 'var(--text-faint)' }}>no stream</div>
        )}
      </div>
    </div>
  );
};
