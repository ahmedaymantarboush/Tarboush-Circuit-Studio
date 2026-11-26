import React from 'react';
import { accuracyOf, accuracyText } from '../catalog/accuracyLabel';

const TONE: Record<string, string> = {
  'vendor-model': '#22c55e', 'generic-model': '#38bdf8', ideal: '#a78bfa', 'visual-only': '#f59e0b', unvalidated: '#94a3b8',
};

/** Honest accuracy label of a part. Wraps instead of overflowing, so it fits a 320 px wide panel. */
export const AccuracyBadge: React.FC<{ kind: string; lang?: string }> = ({ kind, lang }) => {
  const a = accuracyOf(kind);
  return (
    <span
      data-accuracy={a}
      dir={lang === 'AR' ? 'rtl' : 'ltr'}
      style={{
        display: 'inline-block', boxSizing: 'border-box', maxWidth: '100%', minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere',
        fontSize: 10.5, lineHeight: 1.3, padding: '1px 6px', borderRadius: 6, color: TONE[a], border: `1px solid ${TONE[a]}`,
      }}
    >
      {accuracyText(a, lang)}
    </span>
  );
};
