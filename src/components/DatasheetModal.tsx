import React, { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Globe, Loader2, PlusCircle, Search, X } from 'lucide-react';
import {
  inferComponentDraftFromDatasheet,
  searchDatasheetOnline,
  type DatasheetLookupResult,
} from '../services/datasheetService';
import type { ComponentDefinition } from '../types/circuit';
import { makeST } from '../services/studioStrings';
import { isAr } from '../services/uiLang';

interface Props {
  initialQuery: string;
  initialUrl?: string;
  lang?: string;
  onClose: () => void;
  onCreateComponentFromDatasheet: (draft: ComponentDefinition) => void;
}

export const DatasheetModal: React.FC<Props> = ({
  initialQuery,
  initialUrl,
  lang,
  onClose,
  onCreateComponentFromDatasheet,
}) => {
  const t = makeST(lang);
  const [query, setQuery] = useState(initialQuery || 'ESP32-S3');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DatasheetLookupResult | null>(null);
  const [embedUrl, setEmbedUrl] = useState<string | null>(null);

  const runSearch = async (q: string, url?: string) => {
    if (!q.trim()) return;
    setLoading(true);
    setEmbedUrl(null);
    const res = await searchDatasheetOnline(q, url);
    setResult(res);
    setLoading(false);
  };

  useEffect(() => {
    void runSearch(initialQuery || 'ESP32-S3', initialUrl);
  }, [initialQuery, initialUrl]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" dir={isAr(lang) ? 'rtl' : undefined} style={{ maxWidth: 880 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Globe size={17} color="#FF9852" />
            {t('dsTitle')}
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            <X size={14} /> {t('close')}
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            style={{ display: 'flex', gap: 8 }}
          >
            <input
              className="input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('dsSearchPh')}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? <Loader2 size={14} /> : <Search size={14} />}
              {t('dsFetch')}
            </button>
          </form>

          {loading && (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              {t('dsSearching')}
            </div>
          )}

          {!loading && result && (
            <>
              <div
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--syn-text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <BookOpen size={15} color="#FF9852" />
                      <span dir="ltr" lang="en">{result.query}</span>
                      {result.fetchedOnline ? (
                        <span className="chip chip-green">{t('dsLive')}</span>
                      ) : (
                        <span className="chip chip-amber">{t('dsCached')}</span>
                      )}
                    </div>
                    <p dir="ltr" lang="en" style={{ margin: '8px 0', color: 'var(--syn-text)', lineHeight: 1.5, textAlign: isAr(lang) ? 'right' : undefined }}>{result.summary}</p>
                    {result.errorNote && (
                      <div dir="ltr" lang="en" style={{ fontSize: 11, color: 'var(--syn-warn)', textAlign: isAr(lang) ? 'right' : undefined }}>{result.errorNote}</div>
                    )}
                  </div>
                  <button
                    className="btn btn-success btn-sm"
                    onClick={() => {
                      const draft = inferComponentDraftFromDatasheet(
                        result.query,
                        result.summary,
                        result.officialUrl || result.hits[0]?.url || ''
                      );
                      onCreateComponentFromDatasheet(draft);
                    }}
                  >
                    <PlusCircle size={13} /> {t('dsImport')}
                  </button>
                </div>

                {Object.keys(result.specs).length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {Object.entries(result.specs).map(([k, v]) => (
                      <div
                        key={k}
                        dir="ltr"
                        lang="en"
                        style={{
                          background: 'var(--code-bg)',
                          border: '1px solid var(--border)',
                          borderRadius: 6,
                          padding: '4px 9px',
                          fontSize: 11.5,
                        }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>{k}: </span>
                        <b style={{ color: 'var(--syn-text)' }}>{v}</b>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ fontWeight: 600, fontSize: 12, color: 'var(--text-muted)' }}>
                {t('dsDocs', result.hits.length)}
              </div>

              <div className="resp-grid-2" style={{ gap: 8 }}>
                {result.hits.map((hit, idx) => (
                  <div
                    key={idx}
                    style={{
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <div>
                      <span className="chip" dir="ltr" lang="en" style={{ marginBottom: 4 }}>{hit.source}</span>
                      <div dir="ltr" lang="en" style={{ fontWeight: 600, fontSize: 12.5, textAlign: isAr(lang) ? 'right' : undefined }}>{hit.title}</div>
                      {hit.subtitle && (
                        <div dir="ltr" lang="en" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2, textAlign: isAr(lang) ? 'right' : undefined }}>{hit.subtitle}</div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <a
                        href={hit.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm btn-primary"
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={12} /> {t('dsOpen')}
                      </a>
                      {hit.embedUrl && (
                        <button className="btn btn-sm" onClick={() => setEmbedUrl(hit.embedUrl!)}>
                          {t('dsPreview')}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {embedUrl && (
                <div style={{ border: '1px solid var(--border-bright)', borderRadius: 8, overflow: 'hidden', height: 320 }}>
                  <iframe
                    src={embedUrl}
                    title={t('dsPreviewTitle')}
                    style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
