import { BrandLogo } from './BrandLogo';
import { isAr, type UiLang } from '../services/uiLang';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Code2,
  Cpu,
  FolderKanban,
  Globe,
  GraduationCap,
  Home,
  Image as ImageIcon,
  Info,
  Layers,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  PlusCircle,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
  X,
} from 'lucide-react';
import type { DevicePreviewMode } from '../hooks/useViewport';
import { makeEB } from '../services/editorBarStrings';

export type SiteRoute =
  | 'editor'
  | 'home'
  | 'analog'
  | 'examples'
  | 'simulators'
  | 'docs'
  | 'pricing'
  | 'classroom'
  | 'image-to-code'
  | 'projects'
  | 'blog'
  | 'about'
  | 'apps';

const INLINE_LINKS = 5; // the rest live under "All pages" so nothing is clipped off-screen

export type { UiLang };

interface Props {
  activeRoute: SiteRoute;
  theme: 'dark' | 'light';
  compact?: boolean;
  isMobile?: boolean;
  isTablet?: boolean;
  uiLang: UiLang;
  devicePreview: DevicePreviewMode;
  onChangeDevicePreview: (mode: DevicePreviewMode) => void;
  onChangeUiLang: (lang: UiLang) => void;
  /** Desktop app only: opens the GitHub and folders panel. Hidden when not given. */
  onOpenGitHub?: () => void;
  /** Opens the project folder tree. Hidden when not given. */
  onOpenFolder?: () => void;
  onOpenRadio?: () => void;
  onOpenNoise?: () => void;
  onNavigate: (route: SiteRoute) => void;
  onToggleTheme: () => void;
  onNewProject: () => void;
}

/**
 * The one language control. The button itself switches between English and Arabic (Egyptian), which is what almost every
 * press is for; the caret opens the full list so no language is removed and both Arabic variants stay separate. Technical
 * words - FQBN, hex, pin names, compiler output - are never translated, in any language.
 */
export const LangToggle: React.FC<{ uiLang: UiLang; onChange: (l: UiLang) => void; title?: string }> = ({ uiLang, onChange, title }) => {
  const [open, setOpen] = useState(false);
  const t = makeEB(uiLang);
  const arabic = isAr(uiLang);
  const label = uiLang === 'EN' ? 'EN' : arabic ? 'ع' : uiLang;
  const options: Array<{ id: UiLang; text: string }> = [
    { id: 'EN', text: 'English' },
    { id: 'AR', text: 'العربية · مصري' },
    { id: 'MSA', text: 'العربية · فصحى' },
    { id: 'ES', text: 'Español' },
    { id: 'FR', text: 'Français' },
    { id: 'DE', text: 'Deutsch' },
  ];
  return (
    <div style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        className="btn btn-sm"
        data-testid="lang-toggle"
        dir="ltr"
        aria-label={arabic ? t('langSwitchToEnglish') : t('langSwitchToArabic')}
        title={title}
        onClick={() => onChange(arabic ? 'EN' : 'AR')}
        style={{ gap: 4 }}
      >
        <Globe size={12} color="#94a3b8" /> {label}
      </button>
      <button
        className="btn btn-sm"
        data-testid="lang-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('langMenuAll')}
        style={{ padding: '3px 5px', marginInlineStart: -1 }}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ fontSize: 11, lineHeight: 1 }}>▾</span>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
          <div
            role="menu"
            data-testid="lang-options"
            dir="ltr"
            style={{
              position: 'absolute',
              top: '100%',
              insetInlineEnd: 0,
              marginTop: 4,
              zIndex: 41,
              background: 'var(--bg-panel)',
              border: '1px solid var(--border-bright)',
              borderRadius: 8,
              padding: 4,
              minWidth: 170,
              boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
            }}
          >
            {options.map((o) => (
              <button
                key={o.id}
                role="menuitem"
                data-testid={`lang-option-${o.id}`}
                className="btn btn-sm"
                style={{ width: '100%', justifyContent: 'space-between', ...(o.id === uiLang ? { color: 'var(--accent)' } : {}) }}
                onClick={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                <span>{o.text}</span>
                {o.id === uiLang && <span aria-hidden>✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export const SiteHeader: React.FC<Props> = ({
  activeRoute,
  theme,
  compact = false,
  isMobile = false,
  isTablet = false,
  uiLang,
  devicePreview,
  onChangeDevicePreview,
  onChangeUiLang,
  onOpenGitHub,
  onOpenFolder,
  onOpenRadio,
  onOpenNoise,
  onNavigate,
  onToggleTheme,
  onNewProject,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const t = makeEB(uiLang);

  const links: Array<{ route: SiteRoute; label: string; icon: React.ReactNode }> = [
    { route: 'editor', label: t('hdStudio'), icon: <Code2 size={12} /> },
    { route: 'home', label: t('hdHome'), icon: <Home size={12} /> },
    { route: 'analog', label: t('hdAnalog'), icon: <Activity size={12} /> },
    { route: 'examples', label: t('hdExamples'), icon: <Layers size={12} /> },
    { route: 'simulators', label: t('hdSims'), icon: <Cpu size={12} /> },
    { route: 'docs', label: t('hdDocs'), icon: <BookOpen size={12} /> },
    { route: 'pricing', label: t('hdPricing'), icon: <Sparkles size={12} /> },
    { route: 'classroom', label: t('hdSchools'), icon: <GraduationCap size={12} /> },
    { route: 'image-to-code', label: t('hdImg'), icon: <ImageIcon size={12} /> },
    { route: 'projects', label: t('hdProjects'), icon: <FolderKanban size={12} /> },
    { route: 'apps', label: t('hdApps'), icon: <Smartphone size={12} /> },
    { route: 'blog', label: t('hdBlog'), icon: <Newspaper size={12} /> },
    { route: 'about', label: t('hdAbout'), icon: <Info size={12} /> },
  ];

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const handleNav = (r: SiteRoute) => {
    setDrawerOpen(false);
    onNavigate(r);
  };

  return (
    <>
      <header className={`site-header ${compact || isMobile ? 'site-header-compact' : ''}`}>
        <div className="site-header-inner site-header-fluid">
          <button
            className="site-brand-btn"
            onClick={() => handleNav('home')}
            title={t('hdHomeTip')}
          >
            <BrandLogo variant="mark" size={compact || isMobile ? 24 : 30} />
            <span>{compact || isMobile ? 'Tarboush' : 'Tarboush Circuit Studio'}</span>
            {!isMobile && <span className="studio-brand-badge">PRO</span>}
          </button>

          {!isMobile && !isTablet && (
            <nav className="site-nav site-nav-scrollable" aria-label={t('hdNav')}>
              {links.slice(0, INLINE_LINKS).map((l) => (
                <button
                  key={l.route}
                  className={`site-nav-link ${activeRoute === l.route ? 'active' : ''}`}
                  onClick={() => handleNav(l.route)}
                >
                  {l.icon}
                  <span>{l.label}</span>
                </button>
              ))}
              <button className="site-nav-link" onClick={() => setDrawerOpen((o) => !o)} aria-expanded={drawerOpen}>
                <Menu size={12} />
                <span>{t('hdAllPages')}</span>
              </button>
            </nav>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0, marginLeft: isMobile ? 'auto' : 0 }}>
            {!isMobile && !isTablet && (
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-deep)',
                  border: '1px solid var(--border)',
                  borderRadius: 6,
                  padding: 2,
                  gap: 1,
                }}
                title={t('hdLayoutTip')}
              >
                <button
                  className={`btn btn-sm ${devicePreview === 'auto' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px', fontSize: 11 }}
                  onClick={() => onChangeDevicePreview('auto')}
                  title={t('hdAutoTip')}
                >
                  {t('hdAuto')}
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'mobile' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('mobile')}
                  title={t('hdMobTip')}
                >
                  <Smartphone size={11} />
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'tablet' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('tablet')}
                  title={t('hdTabTip')}
                >
                  <Tablet size={11} />
                </button>
                <button
                  className={`btn btn-sm ${devicePreview === 'desktop' ? 'btn-primary' : ''}`}
                  style={{ border: 'none', padding: '2px 5px' }}
                  onClick={() => onChangeDevicePreview('desktop')}
                  title={t('hdDeskTip')}
                >
                  <Monitor size={11} />
                </button>
              </div>
            )}

            <button
              className="btn btn-sm btn-primary"
              onClick={onNewProject}
              title={t('hdNewTip')}
            >
              <PlusCircle size={12} /> {!isMobile && !isTablet && t('hdNew')}
            </button>

            {onOpenFolder && !isMobile && (
              <button className="btn" onClick={onOpenFolder} title={t('hdFolderTip')}>{t('hdFolder')}</button>
            )}
            {onOpenRadio && !isMobile && (
              <button className="btn" onClick={onOpenRadio} title={t('hdRadioTip')}>{t('hdRadio')}</button>
            )}
            {onOpenGitHub && !isMobile && (
              <button className="btn" onClick={onOpenGitHub} title={t('hdGhTip')}>GitHub</button>
            )}

            {!isMobile && !isTablet && <LangToggle uiLang={uiLang} onChange={onChangeUiLang} title={t('hdLangTip')} />}

            <button className="btn btn-sm" onClick={onToggleTheme} title={t('hdThemeTip')}>
              {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            </button>

            {activeRoute !== 'editor' && (
              <button className="btn btn-sm btn-success" onClick={() => handleNav('editor')}>
                Editor <ArrowRight size={12} />
              </button>
            )}

            {(isMobile || isTablet) && (
              <button
                className="btn btn-sm"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label={t('hdMenuBtn')}
              >
                {drawerOpen ? <X size={15} /> : <Menu size={15} />}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile / Tablet Pages Drawer */}
      {drawerOpen && (
        <div className="mobile-drawer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b>{t('hdDrawerTitle')}</b>
            <button className="btn btn-sm" onClick={() => setDrawerOpen(false)}>
              <X size={14} /> {t('hdClose')}
            </button>
          </div>

          <div className="mobile-nav-grid">
            {links.map((l) => (
              <button
                key={l.route}
                className={`btn btn-wrap ${activeRoute === l.route ? 'btn-primary' : ''}`}
                style={{ justifyContent: 'flex-start', padding: '10px 12px', fontSize: 12.5 }}
                onClick={() => handleNav(l.route)}
              >
                {l.icon}
                <span>{l.label}</span>
              </button>
            ))}
          </div>

          {onOpenRadio && (
            <button className="btn btn-sm" data-testid="drawer-radio" style={{ justifyContent: 'flex-start' }} onClick={() => { setDrawerOpen(false); onOpenRadio(); }}>
              {t('hdRadioDrawer')}
            </button>
          )}
          {onOpenNoise && (
            <button className="btn btn-sm" data-testid="drawer-noise" style={{ justifyContent: 'flex-start' }} onClick={() => { setDrawerOpen(false); onOpenNoise(); }}>
              {t('hdNoise')}
            </button>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <button className={`btn btn-sm ${devicePreview === 'auto' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('auto')}>
              {t('hdAutoL')}
            </button>
            <button className={`btn btn-sm ${devicePreview === 'mobile' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('mobile')}>
              {t('hdMobL')}
            </button>
            <button className={`btn btn-sm ${devicePreview === 'tablet' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('tablet')}>
              {t('hdTabL')}
            </button>
            <button className={`btn btn-sm ${devicePreview === 'desktop' ? 'btn-primary' : ''}`} onClick={() => onChangeDevicePreview('desktop')}>
              {t('hdDeskL')}
            </button>
            <LangToggle uiLang={uiLang} onChange={onChangeUiLang} title={t('hdLangTip')} />
          </div>
        </div>
      )}
    </>
  );
};
