import React from 'react';
import { accuracyOf, accuracyText } from '../catalog/accuracyLabel';
import { isAr } from '../services/uiLang';

// Theme tokens only (defined per theme in index.css), so the badge stays readable in dark and light.
const DOT: Record<string, string> = {
  'vendor-model': 'var(--acc-vendor)', 'generic-model': 'var(--acc-generic)', ideal: 'var(--acc-ideal)', 'visual-only': 'var(--acc-visual)',
};

/** Honest accuracy label of a part. Wraps instead of overflowing, so it fits a 320 px wide panel. "Not validated" is shown quietly (muted text, no border, no dot). */
export const AccuracyBadge: React.FC<{ kind: string; lang?: string }> = ({ kind, lang }) => {
  const a = accuracyOf(kind);
  return (
    <span
      data-accuracy={a}
      dir={isAr(lang) ? 'rtl' : 'ltr'}
      style={{
        display: 'inline-block', boxSizing: 'border-box', maxWidth: '100%', minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere',
        fontSize: 10.5, lineHeight: 1.3, padding: a === 'unvalidated' ? 0 : '1px 6px', borderRadius: 6,
        color: a === 'unvalidated' ? 'var(--text-muted)' : 'var(--text-main)',
        border: a === 'unvalidated' ? 'none' : '1px solid var(--border-bright)',
      }}
    >
      {a !== 'unvalidated' && (
        <span aria-hidden="true" style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: DOT[a], marginInlineEnd: 5, verticalAlign: 'baseline' }} />
      )}
      {accuracyText(a, lang)}
    </span>
  );
};
