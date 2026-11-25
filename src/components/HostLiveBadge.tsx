import React, { useSyncExternalStore } from 'react';
import { hostLive } from '../services/hostLive';

/** App-owned indicator: shown whenever a host camera/microphone stream is live. Always has a Stop button. */
export const HostLiveBadge: React.FC = () => {
  const live = useSyncExternalStore(hostLive.subscribe, hostLive.list);
  if (live.length === 0) return null;
  return (
    <div role="status" aria-live="polite" style={{ position: 'fixed', top: 8, right: 8, zIndex: 100000, display: 'flex', flexDirection: 'column', gap: 4 }}>
      {live.map((d) => (
        <div key={`${d.partId}|${d.kind}`} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#7f1d1d', color: '#fff', border: '1px solid #f87171', borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 700 }}>
          <span aria-hidden style={{ width: 9, height: 9, borderRadius: 9, background: '#f87171' }} />
          <span>{d.kind === 'video' ? 'Camera' : 'Microphone'} live: {d.label}</span>
          <button className="btn btn-sm" onClick={() => d.stop?.()} style={{ minHeight: 28 }}>Stop</button>
        </div>
      ))}
    </div>
  );
};
