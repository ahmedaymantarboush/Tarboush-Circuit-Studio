import React, { useEffect, useState } from 'react';
import { makeONT } from '../services/openNoticeStrings';
import { isAr } from '../services/uiLang';

const MODAL = '.modal-backdrop';
/** True while any dialog is on screen. The panel steps aside so it never covers a dialog button. */
function useDialogOpen() {
  const [open, setOpen] = useState(() => typeof document !== 'undefined' && !!document.querySelector(MODAL));
  useEffect(() => {
    const check = () => setOpen(!!document.querySelector(MODAL));
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return open;
}

/** Every notice from opening a project, kept on screen until closed (a toast would hide all but one). */
export function OpenNotices(props: { notices: string[]; lang?: string; onClose: () => void }) {
  // The page observer is mounted only while there is something to show.
  return props.notices.length === 0 ? null : <NoticesList {...props} />;
}

function NoticesList({ notices, lang, onClose }: { notices: string[]; lang?: string; onClose: () => void }) {
  const dialogOpen = useDialogOpen();
  if (dialogOpen) return null;
  const { t, count } = makeONT(lang);
  return (
    <section className="open-notices" role="region" aria-label={t('region')} dir={isAr(lang) ? 'rtl' : undefined}>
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
