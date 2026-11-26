import React from 'react';
import { makeONT } from '../services/openNoticeStrings';

/** Every notice from opening a project, kept on screen until closed (a toast would hide all but one). */
export function OpenNotices({ notices, lang, onClose }: { notices: string[]; lang?: string; onClose: () => void }) {
  if (notices.length === 0) return null;
  const { t, count } = makeONT(lang);
  return (
    <section className="open-notices" role="region" aria-label={t('region')} dir={lang === 'AR' ? 'rtl' : undefined}>
      <div className="open-notices-head">
        <strong>{count(notices.length)}</strong>
        <button type="button" className="open-notices-close" onClick={onClose}>{t('close')}</button>
      </div>
      <ul className="open-notices-list">
        {notices.map((n, i) => <li key={i} dir="auto">{n}</li>)}
      </ul>
    </section>
  );
}
