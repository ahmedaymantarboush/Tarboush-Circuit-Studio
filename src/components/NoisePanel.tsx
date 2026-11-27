import React from 'react';
import { cleanNoise, type NoiseSetting } from '../services/simulationSettings';
import { makeNT } from '../services/noiseStrings';
import { isAr } from '../services/uiLang';

interface Props { noise: NoiseSetting; onChange: (n: NoiseSetting) => void; onClose: () => void; lang?: string }
const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 12, margin: '4px 0' };

/** Project-level on/off switch and seed for realistic noise. The engine hookup comes later: until then the panel says so. */
export const NoisePanel: React.FC<Props> = ({ noise, onChange, onClose, lang }) => {
  const t = makeNT(lang);
  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label={t('title')} style={{ maxWidth: 460, width: '96vw' }}>
        <div className="modal-header"><strong>{t('title')}</strong><button className="btn" onClick={onClose}>{t('close')}</button></div>
        <div className="modal-body" dir={isAr(lang) ? 'rtl' : undefined}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-main)' }}>
            <button
              role="switch" aria-checked={noise.enabled} aria-label={t('switchLabel')} className={noise.enabled ? 'btn btn-primary' : 'btn'}
              style={{ minWidth: 64 }} onClick={() => onChange({ ...noise, enabled: !noise.enabled })}
            >{noise.enabled ? t('on') : t('off')}</button>
            <span>{t('switchLabel')}</span>
          </div>
          <p style={muted}>{t('what')}</p>
          <label style={{ display: 'block', marginBlockStart: 10, color: 'var(--text-main)' }}>
            {t('seed')}
            <input
              type="number" className="input" min={1} step={1} value={noise.seed} disabled={!noise.enabled}
              style={{ display: 'block', marginBlockStart: 4, width: 140, minHeight: 44, direction: 'ltr' }}
              onChange={(e) => { if (e.target.value === '') return; onChange(cleanNoise({ ...noise, seed: Number(e.target.value) })); }}
            />
          </label>
          <p style={muted}>{t('seedHelp')}</p>
          <p role="note" style={{ ...muted, color: 'var(--text-main)' }}>{t('notConnected')}</p>
        </div>
      </div>
    </div>
  );
};
